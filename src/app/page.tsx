'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/contexts/AuthContext'
import { BrandLogo } from '@/components/BrandLogo'

export default function Home() {
  const { user, loading } = useAuth()
  const router = useRouter()

  useEffect(() => {
    if (!loading) {
      if (user) {
        router.push('/dashboard')
      } else {
        router.push('/login')
      }
    }
  }, [user, loading, router])

  return (
    <div className="flex min-h-screen items-center justify-center px-4">
        <div className="surface-card animate-rise max-w-md px-8 py-10 text-center">
          <div className="mx-auto flex w-fit flex-col items-center gap-5">
            <BrandLogo size="md" />
            <span className="eyebrow">Routing</span>
          </div>
        <h1 className="mt-5 text-3xl font-semibold tracking-tight">Opening your workspace</h1>
        <p className="body-copy mt-3">
          We are checking your session and sending you to the right part of the app.
        </p>
      </div>
    </div>
  )
}
