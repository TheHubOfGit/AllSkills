import type { CSSProperties } from 'react'
import cursorLogo from '../assets/apps/cursor.svg'
import claudeLogo from '../assets/apps/claude.svg'
import codexLogo from '../assets/apps/codex.svg'
import copilotLogo from '../assets/apps/copilot.svg'
import geminiLogo from '../assets/apps/gemini.svg'
import openClawLogo from '../assets/apps/openclaw.svg'
import openCodeLogo from '../assets/apps/opencode.svg'
import hermesLogo from '../assets/apps/hermes.svg'

interface AppIconProps {
  appId: string
  label: string
  size?: number
  className?: string
}

const BUILTIN_LOGOS = {
  gemini: { src: geminiLogo, tone: 'white' },
  cursor: { src: cursorLogo, tone: 'white' },
  claude: { src: claudeLogo, tone: 'white' },
  codex: { src: codexLogo, tone: 'white' },
  copilot: { src: copilotLogo, tone: 'white' },
  openclaw: { src: openClawLogo, tone: 'color' },
  opencode: { src: openCodeLogo, tone: 'color' },
  hermes: { src: hermesLogo, tone: 'black' }
} as const

export function AppIcon({ appId, label, size = 16, className = '' }: AppIconProps) {
  const definition = BUILTIN_LOGOS[appId as keyof typeof BUILTIN_LOGOS]
  const frameStyle: CSSProperties = {
    width: size + 8,
    height: size + 8,
    fontSize: Math.max(9, Math.round(size * 0.52))
  }

  return (
    <span className={`app-icon-frame ${className}`} style={frameStyle} aria-hidden="true">
      {definition ? (
        <img
          src={definition.src}
          alt=""
          width={size}
          height={size}
          draggable={false}
          className={`app-brand-logo app-brand-logo--${definition.tone}`}
        />
      ) : (
        <span className="app-icon-initials">{label.slice(0, 2).toUpperCase()}</span>
      )}
    </span>
  )
}

export function SkillConnectionArtwork() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none mx-auto flex w-full max-w-[280px] select-none items-center py-2"
    >
      <span
        className="app-icon-frame"
        style={{
          width: 48,
          height: 48,
          borderRadius: 'var(--radius-panel)',
          color: 'var(--muted-foreground)'
        }}
      >
        <svg
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          focusable="false"
        >
          <rect x="5" y="3" width="14" height="18" rx="2" />
          <path d="M9 8h6M9 12h6M9 16h3" />
        </svg>
      </span>
      <svg
        className="h-28 min-w-0 flex-1 text-[var(--border-hover)]"
        viewBox="0 0 136 112"
        preserveAspectRatio="none"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        focusable="false"
      >
        <path
          d="M0 56h136M64 56V24a8 8 0 0 1 8-8h64M64 56v32a8 8 0 0 0 8 8h64"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <div className="flex shrink-0 flex-col gap-2">
        <AppIcon appId="cursor" label="Cursor" size={24} />
        <AppIcon appId="claude" label="Claude" size={24} />
        <AppIcon appId="codex" label="Codex" size={24} />
      </div>
    </div>
  )
}
