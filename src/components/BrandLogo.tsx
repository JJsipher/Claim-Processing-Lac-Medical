import Image from 'next/image'

type BrandLogoProps = {
  className?: string
  size?: 'sm' | 'md' | 'lg'
}

const sizeClasses = {
  sm: 'w-[6.75rem] lg:w-[7.5rem]',
  md: 'w-[8.25rem] lg:w-[9.5rem]',
  lg: 'w-[10rem] lg:w-[11.25rem]',
} as const

export function BrandLogo({ className = '', size = 'md' }: BrandLogoProps) {
  return (
    <div className={`inline-flex items-center ${className}`.trim()}>
      <Image
        src="/lac-medical-logo.png"
        alt="LAC Medical"
        width={410}
        height={123}
        priority
        unoptimized
        className={`h-auto ${sizeClasses[size]}`}
      />
    </div>
  )
}
