'use client'

type GoogleAuthButtonProps = {
  disabled?: boolean
  label: string
  onClick: () => void
}

export function GoogleAuthButton({
  disabled = false,
  label,
  onClick,
}: GoogleAuthButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="secondary-button flex w-full items-center justify-center gap-3 border-[rgba(189,210,204,0.14)] bg-[rgba(255,255,255,0.04)] text-[var(--page-ink)] hover:bg-[rgba(255,255,255,0.08)]"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        className="h-5 w-5"
      >
        <path
          fill="#EA4335"
          d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.9-5.5 3.9-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.5 14.6 2.5 12 2.5 6.8 2.5 2.5 6.8 2.5 12S6.8 21.5 12 21.5c6.9 0 9.2-4.8 9.2-7.3 0-.5-.1-.9-.1-1.3H12Z"
        />
        <path
          fill="#34A853"
          d="M2.5 7.4l3.2 2.3C6.6 7.9 9.1 6 12 6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.5 14.6 2.5 12 2.5 8.2 2.5 4.9 4.7 2.5 7.4Z"
        />
        <path
          fill="#FBBC05"
          d="M12 21.5c2.5 0 4.7-.8 6.3-2.4l-3-2.4c-.8.6-2 1.1-3.3 1.1-3.9 0-5.2-2.6-5.5-3.9l-3.2 2.4C5.1 19.2 8.3 21.5 12 21.5Z"
        />
        <path
          fill="#4285F4"
          d="M21.2 14.2c0-.5-.1-.9-.1-1.3H12v3.9h5.5c-.3 1.3-1.5 2.3-2.2 2.9l3 2.4c1.8-1.7 3-4.2 3-7.9Z"
        />
      </svg>
      <span>{label}</span>
    </button>
  )
}
