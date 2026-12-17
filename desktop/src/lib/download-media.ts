export function isDownloadedAudio(resource: {local_media_filename?: string; local_media_mime_type?: string}) {
  return !!resource.local_media_filename && (resource.local_media_mime_type === 'audio/mpeg' || /\.mp3$/i.test(resource.local_media_filename));
}
