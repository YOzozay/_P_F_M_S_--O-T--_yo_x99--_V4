import { useState } from 'react'
import OtSettingsCard from '../ot/OtSettingsCard'
import SalaryHistoryCard from '../ot/SalaryHistoryCard'
import SharingCard from '../sharing/SharingCard'
import BackupCard from './BackupCard'
import TelegramCard from './TelegramCard'

interface Props {
  userId: string
  userEmail: string
  activeBookId: string
  booksVersion: number
  onSelectBook: (bookId: string) => void
  onOpenLedgerBook: (bookId: string) => void
  onBooksChanged: () => void
  onGoToOt: () => void
}

export default function SettingsPage({
  userId,
  userEmail,
  activeBookId,
  booksVersion,
  onSelectBook,
  onOpenLedgerBook,
  onBooksChanged,
  onGoToOt,
}: Props) {
  const [syncedSalary, setSyncedSalary] = useState<number | null>(null)

  return (
    <div className="settings-layout">
      <div className="settings-main">
        <OtSettingsCard
          userId={userId}
          externalSalary={syncedSalary}
          onGoToOt={onGoToOt}
        />

        <div className="settings-lower-grid">
          <BackupCard userId={userId} userEmail={userEmail} />
          <TelegramCard userId={userId} />
        </div>
      </div>

      <div className="settings-side">
        <SalaryHistoryCard
          userId={userId}
          onLatestSalaryChanged={(sal) => setSyncedSalary(sal)}
        />

        <SharingCard
          userId={userId}
          userEmail={userEmail}
          activeBookId={activeBookId}
          booksVersion={booksVersion}
          onSelectBook={onSelectBook}
          onOpenLedgerBook={onOpenLedgerBook}
          onBooksChanged={onBooksChanged}
        />
      </div>
    </div>
  )
}
