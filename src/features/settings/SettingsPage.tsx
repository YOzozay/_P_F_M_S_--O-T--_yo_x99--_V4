import { useState } from 'react'
import OtSettingsCard from '../ot/OtSettingsCard'
import SalaryHistoryCard from '../ot/SalaryHistoryCard'

interface Props {
  userId: string
  onGoToOt: () => void
}

export default function SettingsPage({ userId, onGoToOt }: Props) {
  const [syncedSalary, setSyncedSalary] = useState<number | null>(null)

  return (
    <div className="settings-layout">
      <OtSettingsCard
        userId={userId}
        externalSalary={syncedSalary}
        onGoToOt={onGoToOt}
      />

      <div className="settings-side">
        <SalaryHistoryCard
          userId={userId}
          onLatestSalaryChanged={(sal) => setSyncedSalary(sal)}
        />

        <section className="card placeholder-card">
          <span className="badge">Phase 4</span>
          <h2>แชร์สมุดบัญชีกับเพื่อน</h2>
          <p className="text-muted">
            สร้างสมุดใหม่ เชิญเพื่อนผ่าน Gmail และกำหนดสิทธิ์ (Owner / Editor / Viewer) จะพร้อมใช้งานใน Phase 4
          </p>
        </section>
      </div>
    </div>
  )
}
