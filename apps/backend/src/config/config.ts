import 'dotenv/config'
import { parseAllowedOrigins, parseClientUrls } from './env'

export class Config {
  private static instance: Config

  public readonly nodeEnv: string = process.env.NODE_ENV || 'production'
  private readonly clientUrlList: string =
    process.env.CLIENT_URL || 'http://localhost:3000'
  /** The main address of the front end: the first one of `CLIENT_URL`. */
  public readonly clientUrl: string = parseClientUrls(this.clientUrlList)[0]
  public readonly allowedOrigins: string[] = parseAllowedOrigins(
    this.clientUrlList
  )
  public readonly port: string = process.env.PORT || '3000'
  public readonly jwtAccessSecret: string = process.env.JWT_ACCESS_SECRET || ''
  public readonly jwtAccessExpiration: number = parseInt(
    process.env.JWT_ACCESS_EXPIRATION || '15',
    10
  )
  public readonly jwtRefreshSecret: string =
    process.env.JWT_REFRESH_SECRET || ''
  public readonly jwtRefreshExpiration: number = parseInt(
    process.env.JWT_REFRESH_EXPIRATION || '90',
    10
  )

  public readonly jwtVerificationSecret: string =
    process.env.JWT_VERIFICATION_SECRET || ''
  public readonly jwtVerificationExpiration: number = parseInt(
    process.env.JWT_VERIFICATION_EXPIRATION || '10',
    10
  )

  public readonly jwtResetPasswordExpiration: number = parseInt(
    process.env.JWT_RESET_PASSWORD_EXPIRATION || '10',
    10
  )

  public readonly googleClientId: string = process.env.GOOGLE_CLIENT_ID || ''
  public readonly googleSecret: string = process.env.GOOGLE_CLIENT_SECRET || ''
  public readonly googleRedirectUri: string =
    process.env.GOOGLE_REDIRECT_URI || ''

  public readonly xClientId: string = process.env.X_CLIENT_ID || ''
  public readonly xSecret: string = process.env.X_CLIENT_SECRET || ''
  public readonly xRedirectUri: string = process.env.X_REDIRECT_URI || ''

  /** Time between `/ready` failing and the server closing. */
  public readonly shutdownDrainMs: number =
    Number(process.env.SHUTDOWN_DRAIN_SECONDS || 5) * 1000
  public readonly redisUrl: string = process.env.REDIS_URL || ''

  /**
   * Whether the API process also runs the mail worker, a convenience outside
   * production. Unset: on unless `NODE_ENV` is production.
   */
  public readonly embeddedWorker: boolean = process.env.EMBEDDED_WORKER
    ? process.env.EMBEDDED_WORKER === 'true'
    : this.nodeEnv !== 'production'

  static getInstance(): Config {
    if (!this.instance) {
      this.instance = new Config()
    }

    return this.instance
  }
}
