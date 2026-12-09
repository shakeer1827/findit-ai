import { Bot, CheckCircle2, AlertTriangle, XCircle } from 'lucide-react'
import type { AgentStepLog } from '../types'
import { Card, StatusBadge } from './ui'

export function AIAgentActivityPanel({
  steps,
  warnings = [],
  title = 'Multi-Agent AI Pipeline Activity',
}: {
  steps: AgentStepLog[]
  warnings?: string[]
  title?: string
}) {
  if (!steps.length && !warnings.length) return null

  return (
    <Card className="p-5 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Bot className="h-5 w-5 text-brand-600 dark:text-indigo-400" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">{title}</h3>
        </div>
        <span className="text-xs text-slate-500">{steps.length} agents executed</span>
      </div>

      <div className="space-y-2.5">
        {steps.map((s, idx) => (
          <div
            key={`${s.agent_name}-${idx}`}
            className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 px-3.5 py-2.5"
          >
            <div className="flex items-start gap-2.5 min-w-0">
              {s.status === 'completed' && <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />}
              {s.status === 'degraded' && <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />}
              {s.status === 'failed' && <XCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />}
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">{s.agent_name}</p>
                {s.error_message && (
                  <p className="text-[11px] text-amber-700 dark:text-amber-300 mt-0.5">{s.error_message}</p>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-[11px] text-slate-500">{s.duration_ms}ms</span>
              <StatusBadge status={s.status} />
            </div>
          </div>
        ))}
      </div>

      {warnings.length > 0 && (
        <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 p-3 text-xs text-amber-800 dark:text-amber-200 space-y-1">
          {warnings.map((w, i) => (
            <p key={i}>• {w}</p>
          ))}
        </div>
      )}
    </Card>
  )
}
