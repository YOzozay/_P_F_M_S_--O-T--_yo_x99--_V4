import dayjs from 'dayjs'
import { DatePickerInput, MonthPickerInput, TimePicker } from '@mantine/dates'
import { todayBangkok } from '../../lib/date'

dayjs.locale(
  {
    name: 'th',
    weekdays: 'อาทิตย์_จันทร์_อังคาร_พุธ_พฤหัสบดี_ศุกร์_เสาร์'.split('_'),
    weekdaysShort: 'อาทิตย์_จันทร์_อังคาร_พุธ_พฤหัส_ศุกร์_เสาร์'.split('_'),
    weekdaysMin: 'อา._จ._อ._พ._พฤ._ศ._ส.'.split('_'),
    months: 'มกราคม_กุมภาพันธ์_มีนาคม_เมษายน_พฤษภาคม_มิถุนายน_กรกฎาคม_สิงหาคม_กันยายน_ตุลาคม_พฤศจิกายน_ธันวาคม'.split('_'),
    monthsShort: 'ม.ค._ก.พ._มี.ค._เม.ย._พ.ค._มิ.ย._ก.ค._ส.ค._ก.ย._ต.ค._พ.ย._ธ.ค.'.split('_'),
    formats: {
      LT: 'H:mm',
      LTS: 'H:mm:ss',
      L: 'DD/MM/YYYY',
      LL: 'D MMMM YYYY',
      LLL: 'D MMMM YYYY เวลา H:mm',
      LLLL: 'วันddddที่ D MMMM YYYY เวลา H:mm',
    },
    relativeTime: {
      future: 'อีก %s',
      past: '%sที่แล้ว',
      s: 'ไม่กี่วินาที',
      m: '1 นาที',
      mm: '%d นาที',
      h: '1 ชั่วโมง',
      hh: '%d ชั่วโมง',
      d: '1 วัน',
      dd: '%d วัน',
      M: '1 เดือน',
      MM: '%d เดือน',
      y: '1 ปี',
      yy: '%d ปี',
    },
    ordinal: (n: number) => `${n}.`,
  },
  undefined,
  true,
)

const CalendarIcon = (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <rect x="3" y="4" width="18" height="18" rx="2" />
    <path d="M16 2v4M8 2v4M3 10h18" />
  </svg>
)

const ClockIcon = (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </svg>
)

const OT_TIME_PRESETS = ['08:00', '12:00', '17:00', '18:00', '19:00', '20:00', '21:00', '22:00', '00:00', '02:00']

export function DatePickerField({
  label,
  value,
  onChange,
  disabled,
  required,
}: {
  label: string
  value: string
  onChange: (nextDate: string) => void
  disabled?: boolean
  required?: boolean
}) {
  return (
    <DatePickerInput
      label={label}
      value={value || null}
      onChange={(val) => {
        if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val)) {
          onChange(val)
        }
      }}
      valueFormat="DD/MM/YYYY"
      placeholder="เลือกวันที่"
      leftSection={CalendarIcon}
      leftSectionPointerEvents="none"
      presets={[{ value: todayBangkok(), label: 'วันนี้' }]}
      disabled={disabled}
      withAsterisk={required}
      popoverProps={{ withinPortal: true }}
    />
  )
}

const CalendarIconSm = (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <rect x="3" y="4" width="18" height="18" rx="2" />
    <path d="M16 2v4M8 2v4M3 10h18" />
  </svg>
)

export function MonthPickerField({
  label,
  ariaLabel,
  compact,
  value,
  onChange,
  disabled,
}: {
  label?: string
  ariaLabel?: string
  compact?: boolean
  value: string
  onChange: (nextMonth: string) => void
  disabled?: boolean
}) {
  return (
    <MonthPickerInput
      label={compact ? undefined : label}
      aria-label={ariaLabel ?? label ?? 'เลือกเดือน'}
      value={value ? `${value}-01` : null}
      onChange={(val) => {
        if (typeof val === 'string' && val.length >= 7) {
          onChange(val.slice(0, 7))
        }
      }}
      valueFormat="MMMM YYYY"
      placeholder="เลือกเดือน"
      leftSection={compact ? CalendarIconSm : CalendarIcon}
      leftSectionPointerEvents="none"
      disabled={disabled}
      popoverProps={{ withinPortal: true }}
    />
  )
}

export function Time24Field({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string
  value: string
  onChange: (nextTime: string) => void
  disabled?: boolean
}) {
  return (
    <TimePicker
      label={label}
      value={value}
      onChange={(val) => onChange(val.slice(0, 5))}
      format="24h"
      withDropdown
      minutesStep={1}
      presets={OT_TIME_PRESETS}
      closeDropdownOnPresetSelect
      leftSection={ClockIcon}
      leftSectionPointerEvents="none"
      hoursInputLabel={`${label} ชั่วโมง`}
      minutesInputLabel={`${label} นาที`}
      disabled={disabled}
      popoverProps={{ withinPortal: true }}
    />
  )
}
