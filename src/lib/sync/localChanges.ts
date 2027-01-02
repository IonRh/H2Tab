export const LOCAL_SYNC_CHANGE = 'LOCAL_SYNC_CHANGE'

let backgroundHandler: (() => Promise<void>) | undefined

export function setLocalSyncHandler(handler: (() => Promise<void>) | undefined) {
  backgroundHandler = handler
}

/** 本机改动落盘后通知后台，网络状态不影响本地保存。 */
export function notifyLocalSyncChange() {
  const pending = backgroundHandler
    ? backgroundHandler()
    : globalThis.chrome?.runtime?.sendMessage?.({ type: LOCAL_SYNC_CHANGE })
  void pending?.catch(() => {})
}
