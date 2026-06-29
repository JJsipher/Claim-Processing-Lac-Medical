'use client'

import { useEffect, useState } from 'react'
import { getClaimReceiptImageUrl } from '@/lib/db'

type ClaimReceiptPreviewProps = {
  claimRowId: string
  claimTitle?: string | null
}

export function ClaimReceiptPreview({
  claimRowId,
  claimTitle,
}: ClaimReceiptPreviewProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [imageUrl, setImageUrl] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!isOpen || imageUrl || error) {
      return
    }

    let isActive = true

    const loadReceiptImage = async () => {
      try {
        setLoading(true)
        setError('')
        const nextImageUrl = await getClaimReceiptImageUrl(claimRowId)

        if (!isActive) {
          return
        }

        setImageUrl(nextImageUrl)
      } catch (error) {
        if (!isActive) {
          return
        }

        setError(error instanceof Error ? error.message : 'Receipt image unavailable.')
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
  }, [claimRowId, error, imageUrl, isOpen])

  return (
    <div className="rounded-[18px] border border-[rgba(23,43,77,0.08)] bg-white px-4 py-4 shadow-[0_16px_34px_-28px_rgba(31,45,61,0.16)]">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs uppercase tracking-[0.16em] text-[var(--page-ink-soft)]">
            Uploaded receipt
          </p>
          <p className="mt-2 text-sm text-[var(--page-ink-soft)]">
            Open the receipt image only when you need to verify the source document.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setIsOpen((current) => !current)}
          className="secondary-button sm:w-auto"
        >
          {isOpen ? 'Hide receipt image' : 'View receipt image'}
        </button>
      </div>

      {isOpen && (
        <div className="mt-4">
          {loading ? (
            <div className="h-40 rounded-[16px] bg-[rgba(237,244,255,0.95)]" />
          ) : error || !imageUrl ? (
            <p className="text-sm text-[var(--page-ink-soft)]">
              {error || 'Receipt image unavailable.'}
            </p>
          ) : (
            <>
              <div className="flex justify-end">
                <a
                  href={imageUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="secondary-button sm:w-auto"
                >
                  Open full image
                </a>
              </div>

              <a href={imageUrl} target="_blank" rel="noreferrer" className="mt-4 block">
                {/* The receipt URL is a short-lived signed Supabase URL, so we render it directly. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={imageUrl}
                  alt={`${claimTitle?.trim() || 'Claim'} receipt`}
                  className="h-52 w-full rounded-[16px] border border-[rgba(23,43,77,0.08)] bg-[rgba(244,248,255,0.95)] object-contain"
                  loading="lazy"
                />
              </a>
            </>
          )}
        </div>
      )}
    </div>
  )
}
