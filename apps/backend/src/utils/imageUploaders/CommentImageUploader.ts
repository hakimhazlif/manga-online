import path from 'path'
import sharp from 'sharp'
import { COMMENT_IMAGES_ROOT } from '../../config/storage'
import catchAsync from '../catchAsync'
import { ImageUploader } from './ImageUploader'

export class CommentImageUploader extends ImageUploader {
  public uploadCommentImages = this.imageUpload.array('images', 10)

  public resizeCommentImages = catchAsync(async (req, res, next) => {
    if (!req.files) return next()

    req.body.newImages = []

    await Promise.all(
      (req.files as Express.Multer.File[]).map(async (file, index) => {
        const filename = `comment-${req.params.id}-${Math.random() * 10}-${index}.webp`

        await sharp(file.buffer)
          .resize(800, 800, {
            fit: 'inside'
          })
          .toFormat('webp')
          .webp({ quality: 70 })
          .toFile(path.join(COMMENT_IMAGES_ROOT, filename))

        file.filename = filename
        req.body.newImages.push(`/img/comments/${filename}`)
      })
    )

    next()
  })
}
