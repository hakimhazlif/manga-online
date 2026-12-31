import path from 'path'
import sharp from 'sharp'
import { AVATARS_ROOT } from '../../config/storage'
import catchAsync from '../catchAsync'
import { ImageUploader } from './ImageUploader'

export class AvatarUploader extends ImageUploader {
  public uploadUserAvatar = this.imageUpload.single('avatar')

  public resizeUserAvatar = catchAsync(async (req, res, next) => {
    if (!req.file) return next()

    req.file.filename = `avatar-${req.user?.id}-${Math.random() * 10}.webp`

    await sharp(req.file.buffer)
      .resize(400, 400)
      .toFormat('webp')
      .webp({ quality: 70 })
      .toFile(path.join(AVATARS_ROOT, req.file.filename))

    req.body.avatar = `/img/users/${req.file.filename}`

    next()
  })
}
