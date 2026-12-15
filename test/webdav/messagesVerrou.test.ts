import { describe, expect, it } from 'vitest'
import { messageRefusDefinitions } from '../../src/main/distant/messagesVerrou'
import type { ContenuVerrou } from '../../src/main/verrous/types'

const maintenant = new Date()
const ilYa = (minutes: number) => new Date(maintenant.getTime() - minutes * 60_000).toISOString()
const verrou = (sessionId: string, refreshedAt: string, machineId = 'poste-1'): ContenuVerrou => ({
  userId: 'julie', machineId, sessionId, acquiredAt: refreshedAt, refreshedAt, ttl: 300,
})
const SUPPRESSION = 'suppression-anon-fcf7eb7a-1ab8-4902-93ac-b28a72bc5ae4'

describe('message de refus des définitions du corpus', () => {
  it('nomme l’opération restée inachevée et indique où la terminer', () => {
    const message = messageRefusDefinitions(verrou(SUPPRESSION, ilYa(30)), 'poste-1', maintenant)
    expect(message).toContain('opération restée inachevée : suppression d’une règle de pseudonymisation')
    expect(message).toContain('« Une modification reste à terminer »')
    expect(message).not.toContain('Fermez puis rouvrez')
  })

  it('demande d’attendre une opération encore active', () => {
    const message = messageRefusDefinitions(verrou(SUPPRESSION, maintenant.toISOString()), 'poste-1', maintenant)
    expect(message).toContain('opération en cours : suppression d’une règle de pseudonymisation')
    expect(message).toContain('Attendez qu’elle se termine')
  })

  it('ne parle pas d’opération pour un autre poste', () => {
    const message = messageRefusDefinitions(verrou(SUPPRESSION, maintenant.toISOString(), 'poste-2'), 'poste-1', maintenant)
    expect(message).toContain('Le corpus est en cours de modification par julie')
    expect(message).not.toContain('opération')
  })
})
