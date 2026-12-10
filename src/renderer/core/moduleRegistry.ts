import { LauncherModule } from './types.js';

export class ModuleRegistry {
  private readonly modules: LauncherModule[] = [];
  private activeModule: LauncherModule | null = null;
  private stageElement: HTMLElement | null = null;

  public register(module: LauncherModule): void {
    if (this.modules.some((m) => m.id === module.id)) {
      throw new Error(`Modül zaten kayıtlı: ${module.id}`);
    }
    this.modules.push(module);
  }

  public getAll(): readonly LauncherModule[] {
    return this.modules;
  }

  public getActiveId(): string | null {
    return this.activeModule?.id ?? null;
  }

  public bindStage(stageElement: HTMLElement): void {
    this.stageElement = stageElement;
  }

  public async activate(moduleId: string): Promise<void> {
    if (!this.stageElement) {
      throw new Error('Stage element bağlanmadan modül aktive edilemez.');
    }

    const next = this.modules.find((m) => m.id === moduleId);
    if (!next) {
      throw new Error(`Modül bulunamadı: ${moduleId}`);
    }

    if (this.activeModule?.unmount) {
      this.activeModule.unmount();
    }

    this.activeModule = next;
    this.stageElement.innerHTML = `<div class="module-container">${next.render()}</div>`;
    await next.mount(this.stageElement);
  }
}
