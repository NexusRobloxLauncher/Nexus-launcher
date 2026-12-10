import { IpcMain } from 'electron';

/**
 * Gelecekte eklenecek arka plan servisleri (ör. Multi-Launch Mutex Yönetimi,
 * FastFlag JSON Editörü, Launcher Ayarları) için modüler uzantı arayüzü.
 */
export interface MainFeatureService {
  readonly id: string;
  registerIpc(ipcMain: IpcMain): void;
  dispose?(): void;
}

export class FeatureExtensionHost {
  private readonly services: MainFeatureService[] = [];

  public register(service: MainFeatureService, ipcMain: IpcMain): void {
    this.services.push(service);
    service.registerIpc(ipcMain);
  }

  public disposeAll(): void {
    for (const service of this.services) {
      service.dispose?.();
    }
  }
}
