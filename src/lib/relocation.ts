import type { Asset } from '@/types'

export type RelocationSortKey = 'priority' | 'date'
export type RelocationSortDir = 'asc' | 'desc'

// 정렬 키 값이 없는(undefined) 자산을 방향과 무관하게 맨 뒤로 보내기 위한 sentinel.
const NO_PRIORITY = Number.MAX_SAFE_INTEGER
const NO_DATE = '9999-99-99'

/** 이전대상 자산 목록을 우선순위 또는 이전예정일 기준으로 정렬한다.
 *  값이 없는 자산은 정렬 방향과 무관하게 항상 맨 뒤에 온다. */
export function sortRelocationAssets(assets: Asset[], key: RelocationSortKey, dir: RelocationSortDir): Asset[] {
  const withRank = assets.map(a => ({
    asset: a,
    rank: key === 'priority' ? (a.relocationPriority ?? NO_PRIORITY) : (a.relocationDate ?? NO_DATE),
    isEmpty: key === 'priority' ? a.relocationPriority == null : a.relocationDate == null,
  }))
  withRank.sort((x, y) => {
    if (x.isEmpty && !y.isEmpty) return 1
    if (!x.isEmpty && y.isEmpty) return -1
    if (x.isEmpty && y.isEmpty) return 0
    const cmp = x.rank < y.rank ? -1 : x.rank > y.rank ? 1 : 0
    return dir === 'asc' ? cmp : -cmp
  })
  return withRank.map(w => w.asset)
}
