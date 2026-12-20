export const DOWNLOAD_QUALITIES = ['best', '1080p', '720p', '480p', 'audio'];

export function downloadFormatArgs(quality) {
  if (quality === 'audio') return ['-f', 'bestaudio/best', '--extract-audio', '--audio-format', 'mp3'];
  const height = quality === 'best' ? null : Number.parseInt(quality, 10) || 720;
  const format = height ? `bv*[height<=${height}]+ba/b[height<=${height}]/b` : 'bv*+ba/b';
  return ['-f', format, '--merge-output-format', 'mp4'];
}

export function downloadArtifactMime(name, base, quality) {
  if (!name.startsWith(`${base}.`)) return undefined;
  const extension = name.slice(base.length + 1).toLowerCase();
  if (quality === 'audio') return extension === 'mp3' ? 'audio/mpeg' : undefined;
  if (extension === 'mp4') return 'video/mp4';
  if (extension === 'webm') return 'video/webm';
  if (extension === 'mkv') return 'video/x-matroska';
}
