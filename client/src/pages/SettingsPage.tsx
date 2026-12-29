import { useState, useEffect } from 'react'
import QRCode from 'qrcode'
import type { Settings } from '@yanti/shared'
import { api } from '../api'
import { Modal, useAction, useLoad } from '../components/common/ui'
import { CopyButton } from '../components/common/CopyButton'
import { useCourse } from '../components/layout/Shell'

function Code({ url }: { url: string }) {
  const { modules } = QRCode.create(url, { errorCorrectionLevel: 'M' })
  const n = modules.size + 8
  const path = Array.from(modules.data, (filled, i) =>
    filled ? 'M' + (4 + (i % modules.size)) + ' ' + (4 + Math.floor(i / modules.size)) + 'h1v1h-1z' : '',
  ).join('')
  return (
    <svg
      role="img"
      aria-label="局域网二维码"
      viewBox={'0 0 ' + n + ' ' + n}
      shapeRendering="crispEdges"
      width="184"
      height="184"
    >
      <rect width={n} height={n} fill="white" />
      <path d={path} fill="black" />
    </svg>
  )
}
function Network() {
  const { data, waiting, reload } = useLoad(api.network)
  const [address, choose] = useState('')
  if (!data) return waiting
  const urls = data.urls.map((url) => {
    const full = new URL(url)
    if (import.meta.env.DEV) full.port = location.port
    return full.origin
  })
  const url = urls.includes(address) ? address : urls[0]
  return (
    <div className="network">
      <div className="stack">
        <h2>局域网同步</h2>
        {url ? (
          <>
            <p>
              手机或 iPad 连接同一 Wi-Fi 后扫码，直接访问本机题库与学习记录。使用期间请保持服务运行。
            </p>
            <label>
              局域网地址
              <select value={url} onChange={(e) => choose(e.target.value)}>
                {urls.map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
            <div className="row">
              <CopyButton text={url} label="复制地址" />
              <button onClick={reload}>刷新地址</button>
            </div>
          </>
        ) : (
          <>
            <small>未检测到可用的局域网地址。请连接 Wi-Fi 后刷新。</small>
            <button onClick={reload}>刷新地址</button>
          </>
        )}
      </div>
      {url && <Code url={url} />}
    </div>
  )
}
export default function SettingsPage({ protectedApp }: { protectedApp: boolean }) {
  const { settings, saving, saveSettings } = useCourse()
  const [file, pick] = useState<File>()
  const [confirm, ask] = useState(false)
  const { busy, run } = useAction()
  const [restored] = useState(() => sessionStorage.getItem('backup-restored'))
  useEffect(() => {
    sessionStorage.removeItem('backup-restored')
  }, [])
  if (!settings) return <small>加载设置中…</small>
  return (
    <div className="stack max-w-4xl">
      <h1>设置</h1>
      {restored && (
        <p role="status" className="card correct">
          已恢复完整备份，题库和学习记录已刷新。
        </p>
      )}
      <section className="card stack">
        <div className="spread">
          <h2>学习偏好</h2>
          <small>{saving ? '保存中…' : '自动保存'}</small>
        </div>
        <div className="cols">
          <label>
            主题模式
            <select
              disabled={saving}
              value={settings.theme}
              onChange={(e) => saveSettings({ theme: e.target.value as Settings['theme'] })}
            >
              <option value="light">暖纸浅色</option>
              <option value="dark">护眼深色</option>
              <option value="system">跟随系统</option>
            </select>
          </label>
          <label>
            默认多选判分
            <select
              disabled={saving}
              value={settings.multipleChoiceScoring}
              onChange={(e) =>
                saveSettings({
                  multipleChoiceScoring: e.target.value as Settings['multipleChoiceScoring'],
                })
              }
            >
              <option value="partial">漏选得半分，错选不得分</option>
              <option value="strict">严格全对得分</option>
            </select>
          </label>
          <label>
            错题本自动移出
            <select
              disabled={saving}
              value={settings.wrongBookAutoRemoveStreak}
              onChange={(e) => saveSettings({ wrongBookAutoRemoveStreak: Number(e.target.value) })}
            >
              {[1, 2, 3, 4, 5].map((n) => (
                <option value={n} key={n}>
                  连续答对 {n} 次
                </option>
              ))}
            </select>
          </label>
        </div>
      </section>
      <section className="card">
        <Network />
      </section>
      <section className="card stack">
        <div className="spread wrap">
          <h2>数据备份与恢复</h2>
          <button
            className="btn"
            disabled={busy}
            onClick={() =>
              run(async () => {
                const blob = await api.backup()
                const a = document.createElement('a')
                a.href = URL.createObjectURL(blob)
                a.download = 'yanti-' + new Date().toISOString().replace(/[:.]/g, '-') + '.zip'
                a.click()
                window.setTimeout(() => URL.revokeObjectURL(a.href), 30000)
              })
            }
          >
            导出完整备份（ZIP）
          </button>
        </div>
        <small>备份包含题库、学习记录、偏好与全部图片。恢复前建议先导出当前数据。</small>
        <div className="row wrap">
          <input
            className="flex-1 min-w-0"
            type="file"
            accept=".zip"
            aria-label="选择 ZIP 备份"
            onChange={(e) => pick(e.target.files?.[0])}
          />
          <button
            className="btn"
            disabled={busy || !file?.name.toLowerCase().endsWith('.zip')}
            onClick={() => ask(true)}
          >
            从 ZIP 备份恢复
          </button>
        </div>
      </section>
      <section className="card stack">
        <h2>公网访问保护</h2>
        {protectedApp ? (
          <div className="spread">
            <span className="correct">APP_PASSWORD 已开启</span>
            <button
              className="btn"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await api.logout()
                  window.dispatchEvent(new Event('locked'))
                })
              }
            >
              退出登录
            </button>
          </div>
        ) : (
          <p>
            APP_PASSWORD 未开启。请在启动服务前将环境变量 APP_PASSWORD
            设为强口令，然后重启服务。公网访问请同时启用 HTTPS 并限制图片访问。
          </p>
        )}
      </section>
      {confirm && file && (
        <Modal
          title="确认覆盖当前数据？"
          close={() => {
            if (!busy) ask(false)
          }}
        >
          <div className="stack">
            <p className="danger">
              恢复 {file.name} 将替换当前数据库和全部图片。未备份的修改将永久丢失。
            </p>
            <div className="spread">
              <button disabled={busy} onClick={() => ask(false)}>
                取消
              </button>
              <button
                className="primary"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await api.restore(file)
                    sessionStorage.setItem('backup-restored', 'yes')
                    location.reload()
                  })
                }
              >
                {busy ? '恢复中…' : '确认覆盖并恢复'}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
