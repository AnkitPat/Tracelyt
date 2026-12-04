import { redirect } from 'next/navigation'

export default async function LegacyOperationPage({
  params,
}: {
  params: Promise<{ operationName: string }>
}) {
  const { operationName } = await params
  redirect(`/apm/operations/${operationName}`)
}
