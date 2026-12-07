'use strict'

// Detects a raster image by its first bytes. The client's file name and
// Content-Type are not trusted: they decide nothing about how a file is saved
// or served (audit 2026-12-07).

function sniffImageExt(buf) {
  if (!buf || buf.length < 12) return null
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 && buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a) return 'png'
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg'
  if (buf.toString('ascii', 0, 6) === 'GIF87a' || buf.toString('ascii', 0, 6) === 'GIF89a') return 'gif'
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp'
  return null
}

// Extension chosen from an allowlisted MIME type, never from the client's file name.
const MIME_EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/svg+xml': 'svg' }
function extForImageMime(mimetype) {
  return MIME_EXT[String(mimetype || '').toLowerCase()] || null
}

module.exports = { sniffImageExt, extForImageMime }
