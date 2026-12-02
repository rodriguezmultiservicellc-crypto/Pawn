import 'server-only'
import SftpClient from 'ssh2-sftp-client'
import { DAILY_FILE_RE, SUNBIZ_SFTP } from './config'

/**
 * The Florida DOS public SFTP server. Files are read into memory, never
 * written to disk (serverless). ssh2 / ssh2-sftp-client are in
 * next.config serverExternalPackages so the bundler leaves their optional
 * native requires alone.
 */
export type SunbizRemoteFile = { name: string; date: string; size: number }

export function dateFromDailyFilename(name: string): string | null {
  const d = DAILY_FILE_RE.exec(name)?.[1]
  return d ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : null
}

export class SunbizSftp {
  private client = new SftpClient()

  async connect(): Promise<void> {
    await this.client.connect({
      host: SUNBIZ_SFTP.host,
      port: SUNBIZ_SFTP.port,
      username: SUNBIZ_SFTP.username,
      password: SUNBIZ_SFTP.password,
      readyTimeout: 30_000,
    })
  }

  async end(): Promise<void> {
    try {
      await this.client.end()
    } catch {
      /* already closed */
    }
  }

  /** Every daily corporate file on the server, oldest first. */
  async listDailyFiles(): Promise<SunbizRemoteFile[]> {
    const entries = await this.client.list(SUNBIZ_SFTP.remoteDir)
    const out: SunbizRemoteFile[] = []
    for (const e of entries) {
      const date = e.type === '-' ? dateFromDailyFilename(e.name) : null
      if (date) out.push({ name: e.name, date, size: e.size })
    }
    return out.sort((a, b) => a.name.localeCompare(b.name))
  }

  /** One daily file, decoded latin1 (fixed-width ASCII). */
  async downloadBody(filename: string): Promise<string> {
    const buf = (await this.client.get(`${SUNBIZ_SFTP.remoteDir}/${filename}`)) as Buffer
    return buf.toString('latin1')
  }
}
