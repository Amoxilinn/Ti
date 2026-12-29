export type DataMode = 'server' | 'offline' | 'remote'

export type TransportConfig = {
  mode: DataMode
  remoteUrl: string
}

const MODE_KEY = 'yanti_data_mode'
const URL_KEY = 'yanti_remote_url'

const offlineAssets = new Map<string, string>()

export function isNativeApp(): boolean {
  if (typeof window === 'undefined') return false
  const cap = (window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor
  return Boolean(cap?.isNativePlatform?.())
}

export function normalizeServerUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '')
  if (!trimmed) return ''
  if (/^https?:\/\//i.test(trimmed)) return trimmed
  return 'http://' + trimmed
}

export function getTransportConfig(): TransportConfig {
  const native = isNativeApp()
  if (typeof localStorage === 'undefined') {
    return { mode: native ? 'offline' : 'server', remoteUrl: '' }
  }
  const savedMode = localStorage.getItem(MODE_KEY) as DataMode | null
  const remoteUrl = normalizeServerUrl(localStorage.getItem(URL_KEY) || '')
  if (savedMode === 'offline') return { mode: 'offline', remoteUrl }
  if (savedMode === 'remote' && remoteUrl) return { mode: 'remote', remoteUrl }
  if (savedMode === 'server' && !native) return { mode: 'server', remoteUrl }
  return { mode: native ? 'offline' : 'server', remoteUrl }
}

export function setTransportConfig(next: TransportConfig) {
  const remoteUrl = normalizeServerUrl(next.remoteUrl)
  const mode: DataMode =
    next.mode === 'remote' && !remoteUrl
      ? isNativeApp()
        ? 'offline'
        : 'server'
      : next.mode === 'server' && isNativeApp()
        ? 'offline'
        : next.mode
  localStorage.setItem(MODE_KEY, mode)
  localStorage.setItem(URL_KEY, remoteUrl)
  window.dispatchEvent(new CustomEvent('transport-changed', { detail: { mode, remoteUrl } }))
}

export function getApiBase(): string {
  const { mode, remoteUrl } = getTransportConfig()
  return mode === 'remote' ? remoteUrl : ''
}

export function registerOfflineAsset(path: string, dataUrl: string) {
  offlineAssets.set(path, dataUrl)
}

export function clearOfflineAssets() {
  offlineAssets.clear()
}

export function resolveAssetUrl(src?: string): string | undefined {
  if (!src) return src
  const { mode, remoteUrl } = getTransportConfig()
  if (mode === 'offline' && offlineAssets.has(src)) {
    return offlineAssets.get(src)
  }
  if (mode === 'remote' && remoteUrl && src.startsWith('/uploads/')) {
    return remoteUrl + src
  }
  return src
}

export async function testRemoteConnection(
  rawUrl: string,
): Promise<{ ok: boolean; passwordRequired?: boolean; url: string; error?: string }> {
  const url = normalizeServerUrl(rawUrl)
  if (!url) return { ok: false, url: '', error: '请输入服务器地址' }
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), 5000)
  try {
    const res = await fetch(url + '/api/health', {
      credentials: 'include',
      signal: controller.signal,
    })
    if (!res.ok) return { ok: false, url, error: '服务器返回异常状态 ' + res.status }
    const data = (await res.json()) as { ok?: boolean; passwordRequired?: boolean }
    if (!data?.ok) return { ok: false, url, error: '目标地址不是有效的硯题服务' }
    return { ok: true, url, passwordRequired: Boolean(data.passwordRequired) }
  } catch {
    return { ok: false, url, error: '无法连接服务器，请检查地址与网络是否在同一 Wi-Fi' }
  } finally {
    window.clearTimeout(timer)
  }
}
