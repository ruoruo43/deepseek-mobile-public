import type { ReactNode } from 'react'

function StrokeIcon({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      width="22"
      height="22"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.7"
      aria-hidden="true"
    >
      {children}
    </svg>
  )
}

export const DocumentIcon = () => (
  <StrokeIcon>
    <path d="M13.5 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9.5L13.5 3Z" />
    <path d="M13 3v5a2 2 0 0 0 2 2h5M8 13h8m-8 4h5" />
  </StrokeIcon>
)

export const PenIcon = () => (
  <StrokeIcon>
    <path d="m5 15 11-11a2.8 2.8 0 0 1 4 4L9 19l-5 1 1-5Zm9-9 4 4m-5 10h7M5.5 3v5M3 5.5h5" />
  </StrokeIcon>
)

export const IdeaIcon = () => (
  <StrokeIcon>
    <path d="M9 16c0-3-3.5-3.5-3.5-8a6.5 6.5 0 0 1 13 0c0 4.5-3.5 5-3.5 8H9Zm1 3h4m-3 3h2M9.5 9l2.5 2.5L14.5 9M12 11.5V16" />
  </StrokeIcon>
)

export const GridIcon = () => (
  <StrokeIcon>
    {[3, 14].map((x) =>
      [3, 14].map((y) => <rect key={x + '-' + y} x={x} y={y} width="7" height="7" rx="2.2" />)
    )}
  </StrokeIcon>
)

export const ScanIcon = () => (
  <StrokeIcon>
    <path d="M8 3H5a2 2 0 0 0-2 2v3m13-5h3a2 2 0 0 1 2 2v3M3 16v3a2 2 0 0 0 2 2h3m8 0h3a2 2 0 0 0 2-2v-3M7.5 8h9m-9 4h9m-9 4H13" />
  </StrokeIcon>
)

export const LanguagesIcon = () => (
  <StrokeIcon>
    <path d="M3 6h12M9 3v3m3.5 0A17 17 0 0 1 4 17m2-8a15 15 0 0 0 5.5 6.5M12 21l4.5-11L21 21m-7.5-3.6h6" />
  </StrokeIcon>
)

export const ListIcon = () => (
  <StrokeIcon>
    <path d="m3 6 1.6 1.6L7.5 4.5M11 6h10M3 12l1.6 1.6L7.5 10.5M11 12h10M3 18l1.6 1.6L7.5 16.5M11 18h10" />
  </StrokeIcon>
)

export const ExpandIcon = () => (
  <StrokeIcon>
    <path d="M14 4h6v6m0-6-7 7M10 20H4v-6m0 6 7-7" />
  </StrokeIcon>
)

export const EyeIcon = ({ hidden }: { hidden: boolean }) => (
  <StrokeIcon>
    {hidden ? (
      <path d="m3 3 18 18M9 6a11 11 0 0 1 13 6 15 15 0 0 1-3 4M6 7a14 14 0 0 0-4 5 11 11 0 0 0 13 6m-5-8a3 3 0 0 0 4 4" />
    ) : (
      <>
        <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
        <circle cx="12" cy="12" r="3" />
      </>
    )}
  </StrokeIcon>
)
