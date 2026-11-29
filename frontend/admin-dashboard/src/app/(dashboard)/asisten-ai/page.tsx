import type { Metadata } from 'next'
import AsistenAi from './components/asistenai'

export const metadata: Metadata = { title: 'Analitik Tanya Krida' }

export default function Page() {
  return <AsistenAi />
}
