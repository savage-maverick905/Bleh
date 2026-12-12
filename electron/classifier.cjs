const path = require('path');

const COURSE_KEYWORDS = [
  'course', 'courses', 'lecture', 'lectures', 'lec', 'mit', 'cs50', 'stanford',
  'harvard', 'berkeley', 'udemy', 'coursera', 'edx', 'bootcamp', 'tutorial',
  'tutorials', 'syllabus', 'module', 'lesson', 'seminar', 'workshop', 'class',
  'algorithm', 'algorithms', 'calculus', 'physics', 'machine learning', 'deep learning'
];

const VIDEO_EXTENSIONS = new Set([
  '.mp4', '.mkv', '.webm', '.avi', '.mov', '.m4v', '.ts', '.flv', '.wmv'
]);

function isVideoFile(filePath) {
  return VIDEO_EXTENSIONS.has(path.extname(filePath).toLowerCase());
}

function cleanTitle(raw) {
  return raw
    .replace(/\.(mp4|mkv|webm|avi|mov|m4v|ts|flv|wmv|srt|vtt)$/i, '')
    .replace(/[._]+/g, ' ')
    .replace(/\b(1080p|720p|2160p|4k|bluray|brrip|web-dl|webrip|hdtv|x264|x265|hevc|aac|dts|ac3|10bit|hdr|remux|yify|rarbg)\b/gi, '')
    .replace(/[\[(]\s*[\])]/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function extractYear(text) {
  const match = text.match(/[(\[.\s](19\d{2}|20\d{2})(?:[)\].\s]|$)/);
  return match ? parseInt(match[1], 10) : null;
}

function extractLeadingNumber(text) {
  const match = text.match(/(?:lecture|lec|lesson|part|module|week|chapter|episode|ep|#)\s*0*(\d{1,4})/i)
    || text.match(/^(\d{1,4})[\s._-]/);
  return match ? parseInt(match[1], 10) : 9999;
}

function classifyMediaFile(relativePath, rootFolderName, categoryOverride = 'auto') {
  const normalized = relativePath.replace(/\\/g, '/');
  const segments = normalized.split('/').filter(Boolean);
  const fileName = segments[segments.length - 1] || 'Video';
  const parentFolders = segments.slice(0, -1);
  const fullLower = `${rootFolderName}/${normalized}`.toLowerCase();

  const tvMatch = fileName.match(/^(.*?)[\s._-]*[Ss](\d{1,2})[Ee](\d{1,3})/)
    || fileName.match(/^(.*?)[\s._-]*(\d{1,2})x(\d{1,3})/);

  const tokens = new Set(fullLower.split(/[^a-z0-9]+/).filter(Boolean));
  const hasCourseKeyword = COURSE_KEYWORDS.some((kw) =>
    kw.includes(' ') ? fullLower.includes(kw) : tokens.has(kw)
  );

  let libraryType = categoryOverride;
  if (!libraryType || libraryType === 'auto') {
    if (hasCourseKeyword) {
      libraryType = 'course';
    } else if (tvMatch) {
      libraryType = 'tv';
    } else if (
      /movie|movies|film|films|cinema/i.test(fullLower) ||
      extractYear(fileName) !== null
    ) {
      libraryType = 'movie';
    } else if (parentFolders.length >= 2) {
      libraryType = 'course';
    } else {
      libraryType = 'other';
    }
  }

  if (libraryType === 'course') {
    const courseTitle =
      parentFolders.length >= 2
        ? cleanTitle(parentFolders[1])
        : parentFolders.length === 1
        ? cleanTitle(parentFolders[0])
        : cleanTitle(rootFolderName) || 'University Course';

    const moduleName =
      parentFolders.length >= 3
        ? cleanTitle(parentFolders[parentFolders.length - 1])
        : 'Lectures';

    const groupIndex = extractLeadingNumber(moduleName);
    const itemIndex = extractLeadingNumber(fileName);
    const title = cleanTitle(fileName);

    return {
      libraryType: 'course',
      collectionTitle: courseTitle,
      normalizedKey: `course::${courseTitle.toLowerCase()}`,
      title,
      groupName: moduleName,
      groupIndex: groupIndex === 9999 ? 1 : groupIndex,
      itemIndex,
      year: extractYear(courseTitle) || extractYear(fileName),
    };
  }

  if (libraryType === 'tv') {
    const seasonNum = tvMatch ? parseInt(tvMatch[2], 10) : 1;
    const episodeNum = tvMatch ? parseInt(tvMatch[3], 10) : extractLeadingNumber(fileName);
    const rawShow =
      (tvMatch && cleanTitle(tvMatch[1])) ||
      (parentFolders.length >= 2 ? cleanTitle(parentFolders[parentFolders.length - 2]) : null) ||
      (parentFolders.length === 1 ? cleanTitle(parentFolders[0]) : cleanTitle(fileName));

    const showTitle = rawShow || 'TV Series';
    const epClean = cleanTitle(fileName);

    return {
      libraryType: 'tv',
      collectionTitle: showTitle,
      normalizedKey: `tv::${showTitle.toLowerCase()}`,
      title: epClean || `S${String(seasonNum).padStart(2, '0')}E${String(episodeNum).padStart(2, '0')}`,
      groupName: `Season ${seasonNum}`,
      groupIndex: seasonNum,
      itemIndex: episodeNum,
      year: extractYear(showTitle) || extractYear(fileName),
    };
  }

  if (libraryType === 'movie') {
    const year = extractYear(fileName);
    let movieTitle = cleanTitle(fileName);
    if (year) {
      movieTitle = movieTitle.replace(new RegExp(String.raw`[(\[\s]*${year}[)\]\s]*.*$`), '').trim() || movieTitle;
    }

    return {
      libraryType: 'movie',
      collectionTitle: movieTitle,
      normalizedKey: `movie::${movieTitle.toLowerCase()}::${year || ''}`,
      title: movieTitle,
      groupName: 'Feature Film',
      groupIndex: 1,
      itemIndex: 1,
      year,
    };
  }

  const folderGroup = parentFolders.length > 0 ? cleanTitle(parentFolders[parentFolders.length - 1]) : 'General Videos';
  return {
    libraryType: 'other',
    collectionTitle: folderGroup,
    normalizedKey: `other::${folderGroup.toLowerCase()}`,
    title: cleanTitle(fileName),
    groupName: folderGroup,
    groupIndex: 1,
    itemIndex: extractLeadingNumber(fileName),
    year: extractYear(fileName),
  };
}

module.exports = {
  isVideoFile,
  classifyMediaFile,
  cleanTitle,
};
