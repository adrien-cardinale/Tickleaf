export async function requestPersistentStorage(): Promise<void> {
  try {
    const storage: StorageManager | undefined = navigator.storage
    if (!storage?.persist || (await storage.persisted())) return
    await storage.persist()
  } catch (error) {
    console.warn("Stockage persistant refusé", error)
  }
}
