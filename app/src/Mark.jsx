import { useId } from 'react'

// The Strata mark: a price line with the layers Strata cuts beneath it, drawn like rock strata.
const SQ = 'M28 6H72C84 6 94 16 94 28V72C94 84 84 94 72 94H28C16 94 6 84 6 72V28C6 16 16 6 28 6Z'
const CRUST = 'M-4 68L28 51L44 61L104 8L104 16.9L44 69.9L28 59.9L-4 76.9Z'
const UPSIDE = 'M-4 81.1L28 64.1L44 74.1L104 21.1L104 31.9L44 84.9L28 74.9L-4 91.9Z'
const FLOOR = 'M-4 96.1L28 79.1L44 89.1L104 36.1L104 140L-4 140Z'

const TONES = {
  dark: ['#ECEEF1', '#C8893A', '#7E9BBA'],   // on bedrock
  light: ['#141A22', '#C8893A', '#7E9BBA'],  // on paper
  chalk: ['#ECEEF1', '#ECEEF1', '#ECEEF1'],
  ink: ['#141A22', '#141A22', '#141A22'],
}

export default function Mark({ tone = 'dark', size = 32, className, title = 'Strata' }) {
  const id = useId().replace(/:/g, '')
  const [c, u, f] = TONES[tone]
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 100 100" role="img" aria-label={title}>
      <clipPath id={`m${id}`}><path d={SQ} /></clipPath>
      <g clipPath={`url(#m${id})`}>
        <path d={CRUST} fill={c} /><path d={UPSIDE} fill={u} /><path d={FLOOR} fill={f} />
      </g>
    </svg>
  )
}
