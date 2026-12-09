import { useState } from 'react'
import { todayBangkok } from '../../lib/date'
import {
  downloadTextFile,
  formatBackupJson,
  installmentsToCsv,
  recurringToCsv,
  transactionsToCsv,
} from '../../lib/export'
import { otEntriesToCsv } from '../../lib/ot'
import type { InstallmentPayment, RecurringSettlement } from '../../lib/types'
import { fetchFullBackup } from './backup'

interface Props {
  userId: string
  userEmail: string
}

export default function BackupCard({ userId, userEmail }: Props) {
  const [busy, setBusy] = useState<'json' | 'tx' | 'ot' | 'inst' | 'rec' | null>(null)
  const [error, setError] = useState('')
  const [doneMsg, setDoneMsg] = useState('')

  async function exportData(mode: 'json' | 'tx' | 'ot' | 'inst' | 'rec') {
    setBusy(mode)
    setError('')
    setDoneMsg('')
    try {
      const data = await fetchFullBackup(userId, userEmail)
      const stamp = todayBangkok()

      if (mode === 'json') {
        downloadTextFile(
          `ot-finance-backup-${stamp}.json`,
          formatBackupJson(data),
          'application/json;charset=utf-8',
        )
        setDoneMsg(
          `สำรอง JSON แล้ว (${data.transactions.length} รายรับจ่าย · ${data.ot_entries.length} OT · ${data.installment_plans.length} แผนผ่อน · ${data.recurring_obligations?.length ?? 0} รายการประจำ)`,
        )
      } else if (mode === 'tx') {
        downloadTextFile(
          `transactions-all-${stamp}.csv`,
          transactionsToCsv(data.transactions, data.books, data.categories),
          'text/csv;charset=utf-8',
        )
        setDoneMsg(`ส่งออกรายรับจ่าย ${data.transactions.length} รายการเป็น CSV แล้ว`)
      } else if (mode === 'ot') {
        const cutoff = data.ot_settings?.cutoff_day ?? 20
        downloadTextFile(
          `ot-all-${stamp}.csv`,
          otEntriesToCsv(data.ot_entries, cutoff),
          'text/csv;charset=utf-8',
        )
        setDoneMsg(`ส่งออกรายการ OT ${data.ot_entries.length} รายการเป็น CSV แล้ว`)
      } else if (mode === 'inst') {
        const byPlan: Record<string, InstallmentPayment[]> = {}
        for (const p of data.installment_plans) byPlan[p.id] = []
        for (const pay of data.installment_payments) {
          byPlan[pay.plan_id]?.push(pay)
        }
        downloadTextFile(
          `installments-all-${stamp}.csv`,
          installmentsToCsv(data.installment_plans, byPlan),
          'text/csv;charset=utf-8',
        )
        setDoneMsg(`ส่งออกตารางผ่อนชำระ ${data.installment_payments.length} งวดเป็น CSV แล้ว`)
      } else {
        const recPlans = data.recurring_obligations ?? []
        const recSettlements = data.recurring_settlements ?? []
        const byRec: Record<string, RecurringSettlement[]> = {}
        for (const p of recPlans) byRec[p.id] = []
        for (const row of recSettlements) {
          byRec[row.recurring_id]?.push(row)
        }
        downloadTextFile(
          `recurring-all-${stamp}.csv`,
          recurringToCsv(recPlans, byRec),
          'text/csv;charset=utf-8',
        )
        setDoneMsg(`ส่งออกบิลประจำ/ไม่มีกำหนด ${recPlans.length} รายการเป็น CSV แล้ว`)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="card sharing-card" aria-label="สำรองข้อมูลและส่งออก">
      <div className="form-title">
        <div>
          <h2>สำรองข้อมูล &amp; ส่งออก (Backup)</h2>
          <small className="text-muted">
            Supabase Free Plan ไม่ได้สำรองอัตโนมัติ (และหยุดเมื่อไม่ใช้งาน 7 วัน) ควรดาวน์โหลดเก็บไว้เป็นระยะ
          </small>
        </div>
      </div>

      <div className="backup-actions">
        <button
          type="button"
          className="btn-primary full"
          disabled={busy !== null}
          onClick={() => void exportData('json')}
        >
          {busy === 'json' ? 'กำลังสร้างไฟล์สำรอง…' : 'ดาวน์โหลดไฟล์สำรองทั้งหมด (JSON)'}
        </button>

        <div className="backup-csv-grid">
          <button
            type="button"
            className="btn-outline btn-sm"
            disabled={busy !== null}
            onClick={() => void exportData('tx')}
          >
            {busy === 'tx' ? 'กำลังส่งออก…' : 'CSV รายรับจ่ายทั้งหมด'}
          </button>
          <button
            type="button"
            className="btn-outline btn-sm"
            disabled={busy !== null}
            onClick={() => void exportData('ot')}
          >
            {busy === 'ot' ? 'กำลังส่งออก…' : 'CSV ประวัติ OT ทั้งหมด'}
          </button>
          <button
            type="button"
            className="btn-outline btn-sm"
            disabled={busy !== null}
            onClick={() => void exportData('inst')}
          >
            {busy === 'inst' ? 'กำลังส่งออก…' : 'CSV ตารางผ่อนทั้งหมด'}
          </button>
          <button
            type="button"
            className="btn-outline btn-sm"
            disabled={busy !== null}
            onClick={() => void exportData('rec')}
          >
            {busy === 'rec' ? 'กำลังส่งออก…' : 'CSV บิลประจำ / ไม่มีกำหนด'}
          </button>
        </div>
      </div>

      <p className="info-hint">
        คำเตือนความเป็นส่วนตัว: ไฟล์สำรอง JSON และ CSV ไม่ได้เข้ารหัส และรวมข้อมูลเงินเดือน OT รวมถึงรายการในสมุดที่แชร์กับสมาชิกคนอื่น กรุณาเก็บไว้ในที่ปลอดภัยและหลีกเลี่ยงการอัปโหลดหรือส่งต่อในที่สาธารณะ
      </p>

      {error && <p className="error-banner" role="alert">ส่งออกไม่สำเร็จ: {error}</p>}
      {doneMsg && <p className="success-banner" role="status">{doneMsg}</p>}
    </section>
  )
}
