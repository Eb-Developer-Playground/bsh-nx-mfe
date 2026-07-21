import { Component, ElementRef, OnDestroy, ViewChild, AfterViewInit } from '@angular/core';
import { loadRemoteModule } from '@angular-architects/native-federation';

/**
 * Derive the remote's base origin from the manifest URL.
 * The manifest maps "react-mf1" → "http://localhost:4201/remoteEntry.json".
 */
const REMOTE_ORIGIN = 'http://localhost:4201';

/** CSS files for the remote are listed in remoteEntry.json → chunks["mapping-or-exposed"] */
const CSS_LINK_PREFIX = 'react-mf1-css-';

@Component({
  selector: 'app-react-remote',
  standalone: true,
  template: '<div #container></div>',
  styles: [':host { display: block; height: 100%; }'],
})
export class ReactRemoteComponent implements AfterViewInit, OnDestroy {
  @ViewChild('container', { static: true })
  container!: ElementRef<HTMLDivElement>;

  private cleanup: (() => void) | undefined;

  /** Tracks live instances so CSS is added once and removed only when the last instance dies. */
  private static instanceCount = 0;

  async ngAfterViewInit() {
    try {
      const { mount } = await loadRemoteModule<{ mount: (el: HTMLElement) => () => void }>({
        remoteName: 'react-mf1',
        exposedModule: './Bootstrap',
      });

      if (ReactRemoteComponent.instanceCount === 0) {
        await this.loadRemoteStyles();
      }
      ReactRemoteComponent.instanceCount++;

      this.cleanup = mount(this.container.nativeElement);
    } catch (err) {
      console.error('Failed to load react-mf1 remote:', err);
    }
  }

  ngOnDestroy() {
    this.cleanup?.();
    this.cleanup = undefined;

    ReactRemoteComponent.instanceCount--;
    if (ReactRemoteComponent.instanceCount <= 0) {
      this.removeRemoteStyles();
    }
  }

  private async loadRemoteStyles(): Promise<void> {
    try {
      const res = await fetch(`${REMOTE_ORIGIN}/remoteEntry.json`);
      const manifest: { chunks?: { 'mapping-or-exposed'?: string[] } } = await res.json();
      const cssFiles = manifest.chunks?.['mapping-or-exposed'] ?? [];

      for (const file of cssFiles) {
        if (!file.endsWith('.css')) continue;
        const id = `${CSS_LINK_PREFIX}${file}`;
        if (document.getElementById(id)) continue;

        const link = document.createElement('link');
        link.id = id;
        link.rel = 'stylesheet';
        link.href = `${REMOTE_ORIGIN}/${file}`;
        document.head.appendChild(link);
      }
    } catch (err) {
      console.warn('Could not load remote CSS:', err);
    }
  }

  private removeRemoteStyles(): void {
    document.querySelectorAll(`link[id^="${CSS_LINK_PREFIX}"]`).forEach((el) => el.remove());
  }
}
