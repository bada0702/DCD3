import { describe, it, expect } from 'vitest'
import { sortRelocationAssets } from './relocation'
import type { Asset } from '@/types'

function makeAsset(overrides: Partial<Asset> & { id: string }): Asset {
  return {
    assetNumber: 'IT-1', deviceId: null, serial: '', manufacturer: '', model: '',
    purchaseDate: '', warranty: '', status: '이전대상', department: '', owner: '',
    ...overrides,
  }
}

describe('sortRelocationAssets', () => {
  it('우선순위 오름차순으로 정렬한다', () => {
    const assets = [makeAsset({ id: 'a', relocationPriority: 2 }), makeAsset({ id: 'b', relocationPriority: 1 })]
    expect(sortRelocationAssets(assets, 'priority', 'asc').map(a => a.id)).toEqual(['b', 'a'])
  })

  it('우선순위 내림차순으로 정렬한다', () => {
    const assets = [makeAsset({ id: 'a', relocationPriority: 1 }), makeAsset({ id: 'b', relocationPriority: 2 })]
    expect(sortRelocationAssets(assets, 'priority', 'desc').map(a => a.id)).toEqual(['b', 'a'])
  })

  it('우선순위 미지정 자산은 정렬 방향과 무관하게 항상 맨 뒤에 온다', () => {
    const assets = [
      makeAsset({ id: 'noprio' }),
      makeAsset({ id: 'p2', relocationPriority: 2 }),
      makeAsset({ id: 'p1', relocationPriority: 1 }),
    ]
    expect(sortRelocationAssets(assets, 'priority', 'asc').map(a => a.id)).toEqual(['p1', 'p2', 'noprio'])
    expect(sortRelocationAssets(assets, 'priority', 'desc').map(a => a.id)).toEqual(['p2', 'p1', 'noprio'])
  })

  it('이전예정일 오름차순으로 정렬하고 날짜 미지정은 맨 뒤로 보낸다', () => {
    const assets = [
      makeAsset({ id: 'nodate' }),
      makeAsset({ id: 'late', relocationDate: '2026-09-01' }),
      makeAsset({ id: 'early', relocationDate: '2026-08-25' }),
    ]
    expect(sortRelocationAssets(assets, 'date', 'asc').map(a => a.id)).toEqual(['early', 'late', 'nodate'])
  })
})
