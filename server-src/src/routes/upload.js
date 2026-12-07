const router = require('express').Router()
const authMiddleware = require('../middleware/auth')
const prisma = require('../utils/prisma')
const multer = require('multer')
const path = require('path')
const fs = require('fs')
const crypto = require('crypto')
const { sniffImageExt } = require('../lib/image-sniff')

const AVATAR_DIR = '/var/www/centrio-api/uploads/avatars'

// SECURITY (audit 2026-12-07): the saved name used to keep the extension the
// client sent and the type was checked only by the client's Content-Type, so a
// file named x.html or x.js was served from api.centrio.me as a page or a script.
// Now the upload lands under a temporary name, its first bytes decide whether it
// is a PNG/JPEG/GIF/WebP, and only then is it saved as <user>.<real ext>.
const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, AVATAR_DIR),
    filename: (req, file, cb) => cb(null, `${req.user.id}.${crypto.randomBytes(6).toString('hex')}.upload`)
})

const upload = multer({
    storage,
    limits: { fileSize: 5 * 1024 * 1024, files: 1 },
    fileFilter: (req, file, cb) => {
        if (/^image\/(png|jpeg|gif|webp)$/.test(file.mimetype)) cb(null, true)
        else cb(new Error('Только изображения PNG, JPEG, GIF или WebP'))
    }
})

function readHead(file, n = 16) {
    const fd = fs.openSync(file, 'r')
    try {
        const buf = Buffer.alloc(n)
        const read = fs.readSync(fd, buf, 0, n, 0)
        return buf.subarray(0, read)
    } finally { fs.closeSync(fd) }
}

router.post('/avatar', authMiddleware, (req, res, next) => {
    upload.single('avatar')(req, res, (err) => {
        if (!err) return next()
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
            return res.status(400).json({ error: 'Файл слишком большой (максимум 5 МБ)' })
        }
        return res.status(400).json({ error: err.message || 'Не удалось загрузить файл' })
    })
}, async (req, res) => {
    const tmp = req.file && req.file.path
    try {
        if (!tmp) return res.status(400).json({ error: 'Файл не загружен' })
        const ext = sniffImageExt(readHead(tmp))
        if (!ext) {
            fs.unlink(tmp, () => {})
            return res.status(400).json({ error: 'Файл не похож на изображение' })
        }
        const filename = `${req.user.id}.${ext}`
        // Old avatars of this user with another extension are removed, so one user keeps one file.
        for (const other of ['png', 'jpg', 'jpeg', 'gif', 'webp']) {
            if (other !== ext) fs.unlink(path.join(AVATAR_DIR, `${req.user.id}.${other}`), () => {})
        }
        fs.renameSync(tmp, path.join(AVATAR_DIR, filename))
        const avatarUrl = `${process.env.API_URL}/uploads/avatars/${filename}`
        await prisma.user.update({ where: { id: req.user.id }, data: { avatar: avatarUrl } })
        res.json({ avatar: avatarUrl })
    } catch (err) {
        if (tmp) fs.unlink(tmp, () => {})
        console.error('Upload error:', err.message)
        res.status(500).json({ error: 'Ошибка загрузки' })
    }
})

module.exports = router
