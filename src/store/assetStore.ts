// assetStore: projectStore의 project.assets를 그대로 노출하는 thin wrapper.
// 기존 컴포넌트 import 경로를 유지하기 위해 남겨둠.
import { useProjectStore } from './projectStore'
import type { Asset } from '@/types'

export function useAssetStore() {
  const project = useProjectStore(s => s.project)
  const addAsset = useProjectStore(s => s.addAsset)
  const updateAsset = useProjectStore(s => s.updateAsset)
  const updatePortType = useProjectStore(s => s.updatePortType)
  const deleteAsset = useProjectStore(s => s.deleteAsset)
  const getByDeviceId = useProjectStore(s => s.getByDeviceId)

  return {
    assets: (project?.assets ?? []) as Asset[],
    loading: false,
    fetchAssets: async () => {},   // no-op: assets live in project now
    addAsset,
    updateAsset,
    updatePortType,
    deleteAsset,
    getByDeviceId,
  }
}
