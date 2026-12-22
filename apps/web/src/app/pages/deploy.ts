import { Builds } from './builds';
import { Component, inject, signal, effect } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Upload } from 'tus-js-client';
import { environment } from '../../environments/environment';
import { Desk } from '../desk';
@Component({
  imports: [FormsModule, Builds],
  template: ` <h1>Deploy</h1>
    @if (d.me()?.admin) {
      <button [class.btn-secondary]="manual" (click)="manual = false">From GitHub</button>
      <button [class.btn-secondary]="!manual" (click)="manual = true">Upload or promote</button>
    }
    @if (!manual && d.me()?.admin) {
      <repo-builds [picker]="true" />
    } @else {
      <section class="card">
        <label
          >Application<select
            [ngModel]="app"
            (ngModelChange)="choose($event)"
            [disabled]="d.busy()"
          >
            <option value="">Choose application</option>
            @for (a of d.apps(); track a.id) {
              <option [value]="a.id">{{ a.name }} · {{ a.package_name }}</option>
            }
          </select></label
        >
        @if (app) {
          <label
            >Action<select [(ngModel)]="action">
              <option value="upload">Upload Android App Bundle</option>
              <option value="promote">Promote existing build</option>
            </select></label
          >
          @if (action === 'upload') {
            <label
              >Signed .aab file<input
                type="file"
                accept=".aab"
                [disabled]="d.busy()"
                (change)="upload($event)"
            /></label>
            @if (progress()) {
              <progress max="100" [value]="progress()"></progress> {{ progress() }}% ·
              {{ build() ? 'Validated' : 'Checking bundle…' }}
            }
            @if (build(); as f) {
              <p>{{ f.detected_package }} · {{ f.version_name }} ({{ f.version_code }})</p>
              <code>{{ f.sha256 }}</code>
            }
          } @else {
            <label
              >Source version<select [(ngModel)]="source">
                <option [ngValue]="null">Choose a completed release</option>
                @for (t of versions(); track $index) {
                  <option [ngValue]="t">{{ t.source }} · {{ t.version }}</option>
                }
              </select></label
            >
          }
          <div class="form-grid">
            <label
              >Destination<select [(ngModel)]="target">
                @for (t of tracks(); track t.track) {
                  <option [value]="t.track">{{ t.track }}</option>
                }
              </select></label
            >
            @if (target === 'production') {
              <label
                >Rollout %<input type="number" min="0.01" max="100" [(ngModel)]="percent"
              /></label>
            }
            <label>Release name<input [(ngModel)]="name" /></label>
          </div>
          @for (note of notes; track $index) {
            <div class="form-grid">
              <label>Locale<input [(ngModel)]="note.language" /></label
              ><label
                >Release notes<textarea maxlength="500" rows="4" [(ngModel)]="note.text"></textarea>
              </label>
            </div>
          }
          <button class="btn-secondary" (click)="notes.push({ language: '', text: '' })">
            Add translation
          </button>
          <button
            [disabled]="d.busy() || !target || !name || !(action === 'upload' ? build() : source)"
            (click)="submit()"
          >
            Submit for Super Admin review
          </button>
        }
      </section>
    }`,
})
export class Deploy {
  manual = false;
  d = inject(Desk);
  app = '';
  action = 'upload';
  name = '';
  target = '';
  percent = 100;
  source: any = null;
  tracks = signal<any[]>([]);
  versions = signal<any[]>([]);
  progress = signal(0);
  build = signal<any>(null);
  notes = [{ language: 'en-US', text: '' }];
  constructor() {
    effect(() => {
      this.d.org();
      this.reset();
    });
  }
  reset() {
    this.app = '';
    this.source = null;
    this.build.set(null);
    this.progress.set(0);
    this.tracks.set([]);
    this.versions.set([]);
    this.target = '';
    this.name = '';
    this.notes = [{ language: 'en-US', text: '' }];
  }
  choose(id: string) {
    this.reset();
    this.app = id;
    if (id)
      this.d.run(async () => {
        const tracks = await this.d.api('/apps/' + id + '/tracks');
        this.tracks.set(tracks);
        this.target = tracks.find((t: any) => t.track === 'internal')?.track || '';
        this.versions.set(
          tracks.flatMap((t: any) =>
            t.releases
              .filter((r: any) => r.status === 'completed')
              .flatMap((r: any) =>
                r.versionCodes.map((v: string) => ({ source: t.track, version: Number(v) })),
              ),
          ),
        );
      });
  }
  upload(event: Event) {
    const file = (event.target as HTMLInputElement).files?.[0];
    this.build.set(null);
    this.progress.set(0);
    if (!file) return;
    const app = this.app;
    this.d.run(async () => {
      const f = await this.d.api('/uploads', { app, name: file.name, size: file.size });
      const token = await this.d.token();
      try {
        await new Promise<void>((resolve, reject) =>
          new Upload(file, {
            endpoint: environment.supabaseUrl + '/storage/v1/upload/resumable',
            chunkSize: 6 * 1024 * 1024,
            headers: {
              authorization: 'Bearer ' + token,
              apikey: environment.supabasePublishableKey,
            },
            metadata: {
              bucketName: 'dd-release-artifacts',
              objectName: f.private_object_path,
              contentType: 'application/octet-stream',
            },
            retryDelays: [0, 1000, 3000, 5000],
            removeFingerprintOnSuccess: true,
            onProgress: (n, total) => this.progress.set(Math.round((100 * n) / total)),
            onError: () => reject(Error('Upload failed')),
            onSuccess: () => resolve(),
          }).start(),
        );
        const result = await this.d.api('/validate', { app, id: f.id });
        if (app === this.app) this.build.set(result);
      } catch (e) {
        this.progress.set(0);
        throw e;
      }
    });
  }
  submit() {
    if (!confirm('Request ' + this.target + ' deployment for ' + this.name + '?')) return;
    this.d.run(async () => {
      await this.d.api('/requests', {
        app: this.app,
        ...(this.action === 'upload' ? { artifact: this.build().id } : this.source),
        name: this.name,
        target: this.target,
        notes: this.notes,
        fraction: this.target === 'production' ? Number((this.percent / 100).toFixed(4)) : 1,
      });
      this.reset();
    }, 'Submitted for review. Follow progress in History.');
  }
}
