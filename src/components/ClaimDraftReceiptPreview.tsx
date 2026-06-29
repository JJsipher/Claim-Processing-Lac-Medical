'use client'

import { useEffect, useState } from 'react'
import { getClaimDraftReceiptImageUrl } from '@/lib/db'

type ClaimDraftReceiptPreviewProps = {
  draftId: string
  claimTitle?: string | null
  imageClassName?: string
  wrapperClassName?: string
}

export function ClaimDraftReceiptPreview({
  draftId,
  claimTitle,
  imageClassName = 'h-64 w-full rounded-[16px] object-contain',
  wrapperClassName = 'mt-5 rounded-[20px] border border-[rgba(23,43,77,0.08)] bg-[rgba(244,248,255,0.95)] p-4',
}: ClaimDraftReceiptPreviewProps) {
  const [imageUrl, setImageUrl] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let isActive = true

    const loadReceiptImage = async () => {
      try {
        setLoading(true)
        setError('')
        const nextImageUrl = await getClaimDraftReceiptImageUrl(draftId)

        if (!isActive) {
          return
        }

        setImageUrl(nextImageUrl)
      } catch (error) {
        if (!isActive) {
          return
        }

        setError(error instanceof Error ? error.message : 'Saved receipt image unavailable.')
      } finally {
        if (isActive) {
          setLoading(false)
        }
      }
    }

    void loadReceiptImage()

    return () => {
      isActive = false
    }
  }, [draftId])

  return (
    <div className={wrapperClassName}>
      {loading ? (
        <div className="h-64 rounded-[16px] bg-white/60" />
      ) : error || !imageUrl ? (
        <p className="text-sm text-[var(--page-ink-soft)]">{error || 'Saved receipt image unavailable.'}</p>
      ) : (
        <a href={imageUrl} target="_blank" rel="noreferrer" className="block">
          {/* The receipt URL is a short-lived signed Supabase URL, so we render it directly. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={imageUrl}
            alt={`${claimTitle?.trim() || 'Expense'} receipt`}
            className={imageClassName}
            loading="lazy"
          />
        </a>
      )}
    </div>
  )
}
