const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function runCommand(cmd, args) {
  return new Promise((resolve) => {
    execFile(cmd, args, { windowsHide: true, timeout: 6000 }, (err, stdout) => {
      if (err) return resolve('');
      resolve(stdout || '');
    });
  });
}

class DriveManager {
  constructor(db, onDrivesChanged) {
    this.db = db;
    this.onDrivesChanged = onDrivesChanged;
    this.connectedDrives = new Map();
    this.pollInterval = null;
  }

  start() {
    this.refreshDrives();
    this.pollInterval = setInterval(() => this.refreshDrives(), 3500);
  }

  stop() {
    if (this.pollInterval) {
      clearInterval(this.pollInterval);
      this.pollInterval = null;
    }
  }

  getConnectedDrives() {
    return Array.from(this.connectedDrives.values());
  }

  getAllKnownDrives() {
    const known = this.db.all('SELECT * FROM drives ORDER BY last_seen_at DESC');
    return known.map((d) => {
      const live = this.connectedDrives.get(d.id);
      return {
        ...d,
        isOnline: Boolean(live),
        mountPath: live ? live.mountPath : d.last_mount_path,
        freeBytes: live ? live.freeBytes : d.free_bytes,
        totalBytes: live ? live.totalBytes : d.total_bytes,
      };
    });
  }

  resolveMountPath(driveId) {
    const live = this.connectedDrives.get(driveId);
    if (live) return live.mountPath;
    const row = this.db.get('SELECT last_mount_path FROM drives WHERE id = ?', [driveId]);
    if (row && row.last_mount_path && fs.existsSync(row.last_mount_path)) {
      return row.last_mount_path;
    }
    return null;
  }

  resolveAbsolutePath(driveId, relativePath) {
    const mount = this.resolveMountPath(driveId);
    if (!mount) return null;
    return path.join(mount, relativePath);
  }

  matchDriveForPath(targetPath) {
    const normalizedTarget = path.resolve(targetPath);
    let bestMatch = null;

    for (const drive of this.connectedDrives.values()) {
      const normalizedMount = path.resolve(drive.mountPath);
      const isMatch =
        process.platform === 'win32'
          ? normalizedTarget.toLowerCase().startsWith(normalizedMount.toLowerCase())
          : normalizedTarget.startsWith(normalizedMount);

      if (isMatch) {
        if (!bestMatch || normalizedMount.length > bestMatch.mountPath.length) {
          bestMatch = drive;
        }
      }
    }

    if (!bestMatch) {
      const root = path.parse(normalizedTarget).root || normalizedTarget;
      const fallbackId = 'local-' + crypto.createHash('sha1').update(root).digest('hex').slice(0, 12);
      bestMatch = {
        id: fallbackId,
        label: path.basename(root) || root,
        mountPath: root,
        isUsb: false,
        totalBytes: 0,
        freeBytes: 0,
      };
      this.upsertDrive(bestMatch);
    }

    const relativePath = path.relative(bestMatch.mountPath, normalizedTarget) || '.';
    return { drive: bestMatch, relativePath };
  }

  upsertDrive(drive) {
    const now = Date.now();
    this.db.run(
      `INSERT INTO drives (id, label, last_mount_path, is_usb, total_bytes, free_bytes, last_seen_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         label = excluded.label,
         last_mount_path = excluded.last_mount_path,
         is_usb = excluded.is_usb,
         total_bytes = CASE WHEN excluded.total_bytes > 0 THEN excluded.total_bytes ELSE drives.total_bytes END,
         free_bytes = CASE WHEN excluded.free_bytes > 0 THEN excluded.free_bytes ELSE drives.free_bytes END,
         last_seen_at = excluded.last_seen_at`,
      [
        drive.id,
        drive.label,
        drive.mountPath,
        drive.isUsb ? 1 : 0,
        drive.totalBytes || 0,
        drive.freeBytes || 0,
        now,
      ]
    );
  }

  async refreshDrives() {
    let detected = [];
    if (process.platform === 'win32') {
      detected = await this.detectWindowsDrives();
    } else if (process.platform === 'darwin') {
      detected = await this.detectMacDrives();
    } else {
      detected = await this.detectLinuxDrives();
    }

    const prevSignature = Array.from(this.connectedDrives.entries())
      .map(([id, d]) => `${id}:${d.mountPath}`)
      .sort()
      .join('|');

    const nextMap = new Map();
    const newlyConnected = [];

    for (const d of detected) {
      if (!this.connectedDrives.has(d.id)) {
        newlyConnected.push(d);
      }
      nextMap.set(d.id, d);
      this.upsertDrive(d);
    }

    this.connectedDrives = nextMap;

    const nextSignature = Array.from(this.connectedDrives.entries())
      .map(([id, d]) => `${id}:${d.mountPath}`)
      .sort()
      .join('|');

    if (prevSignature !== nextSignature && this.onDrivesChanged) {
      this.onDrivesChanged({
        drives: this.getAllKnownDrives(),
        newlyConnected,
      });
    }
  }

  async detectWindowsDrives() {
    const psScript = `
      $usbDiskNumbers = @(Get-Disk | Where-Object { $_.BusType -eq 'USB' } | Select-Object -ExpandProperty Number)
      $partitions = Get-Partition | Where-Object { $_.DriveLetter }
      $volumes = Get-Volume | Where-Object { $_.DriveLetter }
      $result = foreach ($v in $volumes) {
        $letter = [string]$v.DriveLetter
        $part = $partitions | Where-Object { [string]$_.DriveLetter -eq $letter } | Select-Object -First 1
        $isUsb = $false
        if ($part -and ($usbDiskNumbers -contains $part.DiskNumber)) { $isUsb = $true }
        if ($v.DriveType -eq 'Removable') { $isUsb = $true }
        $cim = Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='$($letter):'" -ErrorAction SilentlyContinue
        [PSCustomObject]@{
          mountPath = "$($letter):\"
          label = if ($v.FileSystemLabel) { $v.FileSystemLabel } else { "Local Disk ($($letter):)" }
          serial = if ($cim -and $cim.VolumeSerialNumber) { $cim.VolumeSerialNumber } else { $v.UniqueId }
          isUsb = $isUsb
          totalBytes = [int64]$v.Size
          freeBytes = [int64]$v.SizeRemaining
        }
      }
      $result | ConvertTo-Json -Compress
    `;

    const raw = await runCommand('powershell.exe', ['-NoProfile', '-Command', psScript]);
    if (!raw.trim()) return [];
    try {
      const parsed = JSON.parse(raw);
      const list = Array.isArray(parsed) ? parsed : [parsed];
      return list
        .filter((item) => item && item.mountPath && fs.existsSync(item.mountPath))
        .map((item) => ({
          id: `win-${item.serial || item.mountPath.replace(/[^A-Z0-9]/gi, '')}`,
          label: item.label || item.mountPath,
          mountPath: item.mountPath,
          isUsb: Boolean(item.isUsb),
          totalBytes: Number(item.totalBytes) || 0,
          freeBytes: Number(item.freeBytes) || 0,
        }));
    } catch {
      return [];
    }
  }

  async detectMacDrives() {
    const volumesRoot = '/Volumes';
    if (!fs.existsSync(volumesRoot)) return [];
    const entries = fs.readdirSync(volumesRoot, { withFileTypes: true });
    const results = [];

    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name === 'Macintosh HD') continue;
      const mountPath = path.join(volumesRoot, entry.name);
      const info = await runCommand('diskutil', ['info', mountPath]);
      const uuidMatch = info.match(/Volume UUID:\s+([A-F0-9-]+)/i);
      const protoMatch = info.match(/Protocol:\s+([^\n]+)/i);
]+)/i);
      const sizeMatch = info.match(/Disk Size:.*\((\d+)\s+Bytes\)/i);
      const isUsb = protoMatch ? /usb|thunderbolt|sd/i.test(protoMatch[1]) : true;

      results.push({
        id: uuidMatch ? `mac-${uuidMatch[1]}` : `mac-${entry.name}`,
        label: entry.name,
        mountPath,
        isUsb,
        totalBytes: sizeMatch ? Number(sizeMatch[1]) : 0,
        freeBytes: 0,
      });
    }
    return results;
  }

  async detectLinuxDrives() {
    const raw = await runCommand('lsblk', ['-J', '-b', '-o', 'NAME,LABEL,UUID,MOUNTPOINT,TRAN,SIZE']);
    if (!raw.trim()) return [];
    try {
      const parsed = JSON.parse(raw);
      const results = [];
      const walk = (devices, parentTran = '') => {
        for (const dev of devices || []) {
          const tran = dev.tran || parentTran;
          if (dev.mountpoint && dev.mountpoint !== '/' && !dev.mountpoint.startsWith('/boot')) {
            results.push({
              id: `lin-${dev.uuid || dev.name}`,
              label: dev.label || path.basename(dev.mountpoint),
              mountPath: dev.mountpoint,
              isUsb: tran === 'usb',
              totalBytes: Number(dev.size) || 0,
              freeBytes: 0,
            });
          }
          if (dev.children) walk(dev.children, tran);
        }
      };
      walk(parsed.blockdevices);
      return results;
    } catch {
      return [];
    }
  }
}

module.exports = { DriveManager };
