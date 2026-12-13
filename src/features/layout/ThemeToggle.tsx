import { Moon, Sun } from 'lucide-react'
import { useThemeMode } from './theme'

export default function ThemeToggle() {
  const { theme, toggleTheme } = useThemeMode()

  return (
    <button
      type="button"
      onClick={toggleTheme}
      className="theme-toggle"
      aria-label={theme === 'dark' ? 'สลับเป็นโหมดสว่าง' : 'สลับเป็นโหมดมืด'}
    >
      {theme === 'dark' ? (
        <Sun size={15} strokeWidth={1.85} aria-hidden="true" />
      ) : (
        <Moon size={15} strokeWidth={1.85} aria-hidden="true" />
      )}
      <span>{theme === 'dark' ? 'สว่าง' : 'มืด'}</span>
    </button>
  )
}
