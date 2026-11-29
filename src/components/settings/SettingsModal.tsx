'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { X, Eye, EyeOff, Check, Pencil, Trash2, Plus, ExternalLink } from 'lucide-react';
import { useMapStore } from '@/store/useMapStore';
import { useSettingsStore, type LlmProviderId } from '@/store/useSettingsStore';
import { useRuntimeConfig } from '@/lib/useRuntimeConfig';
import { MAP_STYLES } from '@/lib/map/styles';
import { createTrip, removeTrip, renameTrip, switchToTrip } from '@/lib/db/trip-actions';

const PROVIDERS: Array<{ id: LlmProviderId | ''; label: string; placeholder: string }> = [
  { id: '', label: '使用服务器配置', placeholder: '' },
  { id: 'google', label: 'Google Gemini', placeholder: 'gemini-2.5-flash' },
  { id: 'openai', label: 'OpenAI', placeholder: 'gpt-5-mini' },
  { id: 'anthropic', label: 'Anthropic Claude', placeholder: 'claude-opus-5-5' },
  { id: 'openai-compatible', label: 'OpenAI 兼容 (DeepSeek / OpenRouter …)', placeholder: 'deepseek-chat' },
];

function Section({ title, children, hint }: { title: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-100">
      <div>
        <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
        {hint && <p className="mt-0.5 text-xs leading-5 text-slate-500">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-xs font-medium text-slate-600">{label}</span>
      {children}
    </label>
  );
}

const inputCls =
  'w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-blue-400 focus:bg-white';

/** BYOK LLM settings, map style / tile override, open-data endpoint overrides, and Trip CRUD. */
export default function SettingsModal() {
  const setOpen = useMapStore((s) => s.setSettingsOpen);
  const trips = useMapStore((s) => s.trips);
  const activeTripId = useMapStore((s) => s.activeTripId);
  const mapStyleId = useMapStore((s) => s.mapStyleId);
  const setMapStyleId = useMapStore((s) => s.setMapStyleId);
  const settings = useSettingsStore();
  const runtime = useRuntimeConfig();
  const [showKey, setShowKey] = useState(false);
  const [editingTrip, setEditingTrip] = useState<string | null>(null);
  const [tripTitle, setTripTitle] = useState('');
  const [newTrip, setNewTrip] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setOpen]);

  const provider = PROVIDERS.find((p) => p.id === settings.llmProvider) ?? PROVIDERS[0];
  const usingByok = Boolean(settings.llmApiKey.trim());

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-slate-900/40 sm:items-center" role="presentation" onClick={() => setOpen(false)}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="设置"
        data-testid="settings-modal"
        className="safe-bottom flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-slate-50 shadow-2xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex items-center justify-between border-b border-slate-200/70 bg-white px-4 py-3">
          <h2 className="text-base font-semibold">设置</h2>
          <button type="button" onClick={() => setOpen(false)} className="rounded-full p-1.5 text-slate-500 hover:bg-slate-100" aria-label="关闭设置">
            <X size={18} />
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
          <Section
            title="AI 模型（BYOK）"
            hint={
              <>
                地图与地点数据完全开源、无需任何 Key；唯一需要的是一个 LLM Key。你的 Key 只保存在本机浏览器（localStorage），每次请求经 HTTPS 头发送，服务器仅在本次请求内存中使用、不记录。
                {runtime && (
                  <span className="mt-1 block">
                    服务器状态：
                    {runtime.hasServerLlmKey ? (
                      <span className="text-green-700">已配置 {runtime.serverProvider}（{runtime.demoMode ? '公共演示模式，有限流' : '自托管'}）</span>
                    ) : (
                      <span className="text-amber-700">未配置 LLM Key，请填写你自己的 Key</span>
                    )}
                  </span>
                )}
              </>
            }
          >
            <Field label="提供商">
              <select
                className={inputCls}
                value={settings.llmProvider}
                onChange={(e) => settings.update({ llmProvider: e.target.value as LlmProviderId | '' })}
              >
                {PROVIDERS.map((p) => (
                  <option key={p.id || 'server'} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </Field>
            {settings.llmProvider && (
              <>
                <Field label="模型（留空使用默认）">
                  <input
                    className={inputCls}
                    value={settings.llmModel}
                    placeholder={provider.placeholder}
                    onChange={(e) => settings.update({ llmModel: e.target.value })}
                    autoComplete="off"
                    spellCheck={false}
                  />
                </Field>
                <Field label="API Key">
                  <div className="flex gap-2">
                    <input
                      className={inputCls}
                      type={showKey ? 'text' : 'password'}
                      value={settings.llmApiKey}
                      placeholder="仅保存在本机"
                      onChange={(e) => settings.update({ llmApiKey: e.target.value })}
                      autoComplete="off"
                      spellCheck={false}
                    />
                    <button
                      type="button"
                      className="shrink-0 rounded-xl border border-slate-200 px-3 text-slate-500"
                      onClick={() => setShowKey((v) => !v)}
                      aria-label={showKey ? '隐藏 Key' : '显示 Key'}
                    >
                      {showKey ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </Field>
                {settings.llmProvider === 'openai-compatible' && (
                  <Field label="Base URL（https，例如 https://api.deepseek.com/v1）">
                    <input
                      className={inputCls}
                      value={settings.llmBaseUrl}
                      placeholder="https://openrouter.ai/api/v1"
                      onChange={(e) => settings.update({ llmBaseUrl: e.target.value })}
                      autoComplete="off"
                      spellCheck={false}
                    />
                  </Field>
                )}
                <p className="text-xs text-slate-500">
                  {usingByok ? '✓ 将使用你自己的 Key。' : '未填写 Key 时会回退到服务器配置（若有）。'}本地 Ollama 请在服务器 .env 中设置 OPENAI_BASE_URL。
                </p>
              </>
            )}
          </Section>

          <Section title="地图" hint="OpenFreeMap 开源矢量瓦片，无 Key、无用量上限。也可填写任意 MapLibre 样式 URL（如自托管 PMTiles）。">
            <div className="grid grid-cols-4 gap-2">
              {MAP_STYLES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setMapStyleId(s.id)}
                  className={`rounded-xl border px-2 py-2 text-xs ${
                    mapStyleId === s.id && !settings.customTileStyleUrl ? 'border-blue-500 bg-blue-50 font-semibold text-blue-700' : 'border-slate-200 bg-white'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
            <Field label="自定义样式 URL（可选）">
              <input
                className={inputCls}
                value={settings.customTileStyleUrl}
                placeholder="https://tiles.openfreemap.org/styles/liberty"
                onChange={(e) => settings.update({ customTileStyleUrl: e.target.value })}
                autoComplete="off"
                spellCheck={false}
              />
            </Field>
          </Section>

          <Section
            title="开放数据端点（可选）"
            hint={
              runtime && !runtime.allowEndpointOverrides
                ? '此部署已禁用客户端端点覆盖。'
                : '指向你自托管的 Overpass / Photon / Valhalla（仅支持公网 https）。留空使用默认公共实例。'
            }
          >
            <Field label="Overpass API">
              <input
                className={inputCls}
                value={settings.overpassUrl}
                placeholder="https://overpass-api.de/api/interpreter"
                onChange={(e) => settings.update({ overpassUrl: e.target.value })}
                spellCheck={false}
              />
            </Field>
            <Field label="Photon">
              <input
                className={inputCls}
                value={settings.photonUrl}
                placeholder="https://photon.komoot.io/api"
                onChange={(e) => settings.update({ photonUrl: e.target.value })}
                spellCheck={false}
              />
            </Field>
            <Field label="Valhalla">
              <input
                className={inputCls}
                value={settings.valhallaUrl}
                placeholder="https://valhalla1.openstreetmap.de"
                onChange={(e) => settings.update({ valhallaUrl: e.target.value })}
                spellCheck={false}
              />
            </Field>
          </Section>

          <Section title="行程" hint="行程、图层与对话保存在本机 IndexedDB，离线也能查看已规划的路线。">
            <ul className="divide-y divide-slate-100">
              {trips.map((t) => (
                <li key={t.id} className="flex items-center gap-2 py-2">
                  {editingTrip === t.id ? (
                    <>
                      <input
                        className={inputCls}
                        value={tripTitle}
                        autoFocus
                        onChange={(e) => setTripTitle(e.target.value)}
                        onKeyDown={async (e) => {
                          if (e.key === 'Enter') {
                            await renameTrip(t.id, tripTitle);
                            setEditingTrip(null);
                          }
                        }}
                      />
                      <button
                        type="button"
                        className="shrink-0 rounded-lg p-2 text-blue-600"
                        aria-label="保存名称"
                        onClick={async () => {
                          await renameTrip(t.id, tripTitle);
                          setEditingTrip(null);
                        }}
                      >
                        <Check size={16} />
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        className={`min-w-0 flex-1 truncate text-left text-sm ${t.id === activeTripId ? 'font-semibold text-blue-700' : ''}`}
                        onClick={() => t.id !== activeTripId && void switchToTrip(t.id)}
                      >
                        {t.id === activeTripId ? '● ' : ''}
                        {t.title}
                      </button>
                      <button
                        type="button"
                        className="shrink-0 rounded-lg p-2 text-slate-400 hover:text-slate-600"
                        aria-label={`重命名 ${t.title}`}
                        onClick={() => {
                          setEditingTrip(t.id);
                          setTripTitle(t.title);
                        }}
                      >
                        <Pencil size={14} />
                      </button>
                      <button
                        type="button"
                        className="shrink-0 rounded-lg p-2 text-slate-400 hover:text-red-600"
                        aria-label={`删除 ${t.title}`}
                        onClick={() => {
                          if (window.confirm(`删除行程「${t.title}」及其所有图层和对话？`)) void removeTrip(t.id);
                        }}
                      >
                        <Trash2 size={14} />
                      </button>
                    </>
                  )}
                </li>
              ))}
            </ul>
            <form
              className="flex gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!newTrip.trim()) return;
                await createTrip(newTrip);
                setNewTrip('');
              }}
            >
              <input className={inputCls} value={newTrip} placeholder="新行程，例如「东京 2026 秋」" onChange={(e) => setNewTrip(e.target.value)} />
              <button type="submit" className="flex shrink-0 items-center gap-1 rounded-xl bg-blue-600 px-3 text-sm text-white disabled:bg-slate-300" disabled={!newTrip.trim()}>
                <Plus size={14} /> 新建
              </button>
            </form>
          </Section>

          <Section title="关于">
            <p className="text-xs leading-5 text-slate-500">
              地图数据 © OpenStreetMap contributors，依 ODbL 授权；矢量瓦片 OpenFreeMap；POI 来自 Overpass / Photon / Nominatim；路线由 Valhalla / OSRM 计算。OSM 不含星级评分，评价请点击地点卡片中的「看评价」跳转查看。
            </p>
            <a
              href="https://www.openstreetmap.org/copyright"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs text-blue-600"
            >
              OpenStreetMap 版权与授权 <ExternalLink size={11} />
            </a>
            <button type="button" className="block text-xs text-slate-400 underline" onClick={() => settings.reset()}>
              重置所有设置
            </button>
          </Section>
        </div>
      </div>
    </div>
  );
}
