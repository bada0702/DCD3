import { describe, it, expect } from 'vitest'
import { computeLibraryPortGroupUpdates } from './db'
import type { DeviceSpec } from '@/types'

type Spec = DeviceSpec & { id: string }

// portGroups 도입 이전(구버전) 시드 형태 — 실제 브라우저에 남아있는 레코드를 흉내낸다
const OLD_SEED: Spec[] = [
  { id: 'spec-1', category: 'Server', manufacturer: 'Dell', model: 'PowerEdge R750 (2U)', u: 2, depth: 780, weight: 28, power: 750, ports: 4 },
  { id: 'spec-7', category: 'Network', manufacturer: 'Cisco', model: 'Catalyst 9300 48P (1U)', u: 1, depth: 460, weight: 9, power: 300, ports: 48 },
  { id: 'spec-8', category: 'Network', manufacturer: 'Arista', model: '7050X Switch (1U)', u: 1, depth: 500, weight: 8, power: 250, ports: 32 },
  { id: 'spec-9', category: 'Network', manufacturer: 'Cisco', model: 'Nexus 9000 (2U)', u: 2, depth: 600, weight: 22, power: 650, ports: 64 },
  { id: 'spec-10', category: 'Network', manufacturer: 'Juniper', model: 'QFX5120 (1U)', u: 1, depth: 520, weight: 9, power: 300, ports: 48 },
  { id: 'spec-11', category: 'Storage', manufacturer: 'Dell', model: 'PowerVault ME5 (2U)', u: 2, depth: 600, weight: 24, power: 400, ports: 4 },
  { id: 'spec-12', category: 'Storage', manufacturer: 'NetApp', model: 'FAS2820 (2U)', u: 2, depth: 700, weight: 38, power: 700, ports: 4 },
  { id: 'spec-13', category: 'Storage', manufacturer: 'NetApp', model: 'AFF A400 (4U)', u: 4, depth: 700, weight: 45, power: 900, ports: 8 },
  { id: 'spec-14', category: 'Storage', manufacturer: 'Pure Storage', model: 'FlashArray //X50 (3U)', u: 3, depth: 700, weight: 40, power: 800, ports: 4 },
  { id: 'spec-15', category: 'Backup', manufacturer: 'Dell', model: 'PowerProtect DD3300 (2U)', u: 2, depth: 600, weight: 22, power: 500, ports: 4 },
  { id: 'spec-18', category: 'Power', manufacturer: 'APC', model: 'Smart-UPS RT 10kVA (4U)', u: 4, depth: 700, weight: 80, power: 0, ports: 0 },
  { id: 'spec-20', category: 'PDU', manufacturer: 'APC', model: 'Rack PDU 2G 32A (1U)', u: 1, depth: 100, weight: 5, power: 0, ports: 24 },
  { id: 'spec-21', category: 'PDU', manufacturer: 'Raritan', model: 'PX3 Smart PDU (1U)', u: 1, depth: 180, weight: 9, power: 0, ports: 24 },
]

describe('computeLibraryPortGroupUpdates', () => {
  it('구버전 시드(spec-7~14, 20~21)를 FC/SFP+/Power 구성으로 마이그레이션한다', () => {
    const updates = computeLibraryPortGroupUpdates(OLD_SEED)
    const ids = updates.map(u => u.id).sort()
    expect(ids).toEqual(['spec-10', 'spec-11', 'spec-12', 'spec-13', 'spec-14', 'spec-20', 'spec-21', 'spec-7', 'spec-8', 'spec-9'])

    const cisco9300 = updates.find(u => u.id === 'spec-7')!
    expect(cisco9300.ports).toBe(52)
    expect(cisco9300.portGroups).toEqual([{ type: 'RJ45', count: 48 }, { type: 'SFP+', count: 4 }])

    const netapp = updates.find(u => u.id === 'spec-12')!
    expect(netapp.ports).toBe(6)
    expect(netapp.portGroups).toEqual([{ type: 'RJ45', count: 2 }, { type: 'FC-16G', count: 4 }])

    const pdu = updates.find(u => u.id === 'spec-20')!
    expect(pdu.portGroups).toEqual([{ type: 'Power-C13', count: 24 }])
  })

  it('마이그레이션 대상이 아닌 스펙(서버·백업·UPS)은 건드리지 않는다', () => {
    const updates = computeLibraryPortGroupUpdates(OLD_SEED)
    const untouchedIds = updates.map(u => u.id)
    expect(untouchedIds).not.toContain('spec-1')
    expect(untouchedIds).not.toContain('spec-15')
    expect(untouchedIds).not.toContain('spec-18')
  })

  it('사용자가 모델명을 바꾼 레코드는 스킵한다', () => {
    const specs = OLD_SEED.map(s => s.id === 'spec-7' ? { ...s, model: 'Catalyst 9300 48P (개조)' } : s)
    const updates = computeLibraryPortGroupUpdates(specs)
    expect(updates.find(u => u.id === 'spec-7')).toBeUndefined()
  })

  it('사용자가 포트 수를 직접 바꾼 레코드는 스킵한다', () => {
    const specs = OLD_SEED.map(s => s.id === 'spec-11' ? { ...s, ports: 8 } : s)
    const updates = computeLibraryPortGroupUpdates(specs)
    expect(updates.find(u => u.id === 'spec-11')).toBeUndefined()
  })

  it('이미 portGroups가 있는 레코드는 다시 건드리지 않는다(재실행 시 idempotent)', () => {
    const firstPass = computeLibraryPortGroupUpdates(OLD_SEED)
    // 첫 실행 결과를 반영한 상태로 두 번째 실행 — 아무 것도 갱신되지 않아야 한다
    const merged = OLD_SEED.map(s => firstPass.find(u => u.id === s.id) ?? s)
    const secondPass = computeLibraryPortGroupUpdates(merged)
    expect(secondPass).toEqual([])
  })
})
