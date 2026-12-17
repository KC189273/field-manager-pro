import { NextRequest, NextResponse } from 'next/server'
import { getSession } from '@/lib/auth'
import { Resend } from 'resend'

const resend = new Resend(process.env.RESEND_API_KEY!)

export async function POST(req: NextRequest) {
  const session = await getSession()
  if (!session || session.role !== 'developer') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const { html } = await req.json()
  if (!html) return NextResponse.json({ error: 'html required' }, { status: 400 })

  await resend.emails.send({
    from: 'Field Manager Pro <noreply@fieldmanagerpro.app>',
    to: [session.email],
    subject: `FMP Investor Update — ${new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}`,
    html,
  })

  return NextResponse.json({ ok: true })
}
