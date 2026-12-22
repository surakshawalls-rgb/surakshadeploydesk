import { Component, inject, signal, computed, DestroyRef, input, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Desk } from '../desk';
@Component({
  selector: 'repo-builds',
  imports: [FormsModule, RouterLink],
  template: `
    @if (!picker()) {
      <h1>Build activity</h1>
      <a routerLink="/deploy">Prepare a release</a>
    }
    @if (d.me()?.admin) {
      <section class="card">
        <div class="page-title">
          <div>
            <strong>Local build agent</strong>
            @if (agent(); as a) {
              <p>
                {{ a.paused ? 'Paused' : 'Online' }} · {{ a.cores }} CPU threads ·
                {{ gb(a.free) }} GB RAM free · {{ gb(a.disk) }} GB disk free
              </p>
            } @else {
              <p>Offline · Start with npm run dev:agent</p>
            }
          </div>
          <button class="btn-secondary" (click)="refresh()">Refresh status</button>
        </div>
        @if (picker()) {
          <p><a routerLink="/setup-guide">Application setup and signing guide</a></p>
          <div class="page-title">
            <div>
              <h2>{{ owner() || 'GitHub' }}</h2>
              <p>
                {{
                  loading()
                    ? 'Scanning repositories…'
                    : repos().length + ' repositories · ' + targets().length + ' Android targets'
                }}
              </p>
            </div>
            <button [disabled]="loading()" class="btn-secondary" (click)="load()">Rescan</button>
          </div>
          @if (problem()) {
            <p role="status">{{ problem() }}</p>
          }
          <label
            >Find an application<input
              type="search"
              [ngModel]="filter()"
              (ngModelChange)="filter.set($event)"
              placeholder="Repository or Android package"
          /></label>
          <div class="repos">
            @for (r of filtered(); track r.id) {
              <button
                [attr.aria-pressed]="selected()?.id === r.id"
                [class.btn-secondary]="selected()?.id !== r.id"
                (click)="pick(r)"
              >
                <strong>{{ r.repo.split('/')[1] }}</strong>
                <small>{{ r.branch }} · {{ r.private ? 'Private' : 'Public' }}</small>
                <small>{{ label(r) }}</small>
              </button>
            }
          </div>
          @if (selected(); as r) {
            <h3>{{ r.repo }}</h3>
            @if (!r.pkg) {
              <p>
                {{ r.status }}. This build needs an Android app module, Gradle wrapper and supported
                version fields.
              </p>
            } @else {
              <p>{{ r.pkg }} · {{ r.status }} · Source version {{ r.version }} ({{ r.code }})</p>
              @if (duplicates(r)) {
                <p class="warning">
                  Shared package ID with {{ duplicates(r) }}. Only the repository paired with this
                  app’s signing profile can build.
                </p>
              }
              @if (application(r); as a) {
                @if (r.ready) {
                  <label
                    >Commit on {{ r.branch }}
                    <select [ngModel]="commit()" (ngModelChange)="commit.set($event)">
                      @for (c of commits(); track c.sha) {
                        <option [value]="c.sha">
                          {{ c.sha === r.sha ? 'Latest · ' : '' }}{{ c.sha.slice(0, 9) }} ·
                          {{ c.title }}
                        </option>
                      }
                    </select></label
                  >
                  <code>{{ commit() }}</code>
                  <p>
                    DeployDesk fetches this commit into a clean workspace, builds and signs the
                    bundle, and sends it for internal review. Google Play requires a separate
                    approval.
                  </p>
                  <button
                    [disabled]="d.busy() || !commit() || !agent() || agent()?.paused || loading()"
                    (click)="start(r, a.id, commit())"
                  >
                    Build &amp; request approval
                  </button>
                } @else {
                  <p>
                    Pair this repository with its upload keystore once on the agent PC. Run the
                    command from the DeployDesk folder. The prompts keep passwords on this computer.
                  </p>
                  <code
                    >powershell.exe -NoProfile -File ./apps/server/configure-signing.ps1
                    -Application {{ a.id }} -Repository {{ r.id }}</code
                  >
                  <p>
                    Rescan after setup. Changing a pairing affects which repository can sign for
                    this application.
                  </p>
                }
              } @else {
                <p>
                  Register this package in the selected organization to enable signing. An existing
                  package in another organization must be managed there.
                </p>
                <label>Application name<input #name [value]="r.repo.split('/')[1]" /></label>
                <label>Upload certificate SHA-256<input #cert /></label>
                <button
                  [disabled]="d.busy() || !d.org()"
                  (click)="register(r, name.value, cert.value)"
                >
                  Register application
                </button>
              }
            }
          }
        }
      </section>
      @if (picker()) {
        <h2>Recent builds</h2>
      }
      @for (j of visible(); track j.id) {
        <article class="card">
          <span class="environment">{{ j.mode }} · {{ j.state }}</span>
          <h3>{{ j.repo }} · {{ j.version }} ({{ j.code }})</h3>
          <p>
            {{ j.branch }} · <code>{{ j.sha }}</code>
          </p>
          <p>{{ j.summary }}</p>
          @if (j.steps?.length) {
            <details>
              <summary>{{ j.steps.at(-1).step }}</summary>
              @for (s of j.steps; track $index) {
                <p>{{ time(s.at) }} · {{ s.step }}</p>
              }
            </details>
          }
          @if (j.problem) {
            <p>{{ j.problem }}</p>
          }
          @if (j.url) {
            <a [href]="j.url" target="_blank" rel="noopener noreferrer">Original GitHub run</a>
          }
          @if (j.state === 'Running' || j.state === 'Queued') {
            <button class="btn-danger" (click)="cancel(j)">Cancel build</button>
          }
          @if (j.local && ['Build failed', 'Cancelled'].includes(j.state)) {
            <button [disabled]="!agent() || d.busy()" (click)="start(j, j.app, j.sha)">
              Retry this commit
            </button>
          }
          @if (j.request) {
            <p>Deployment · {{ status(j.request) }}</p>
            <a routerLink="/approvals">Review requests</a>
          }
        </article>
      } @empty {
        <p>No builds in this organization.</p>
      }
    } @else {
      Super Admin access required.
    }
  `,
  styles: [
    `
      .repos {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr));
        gap: 6px;
        max-height: 340px;
        overflow: auto;
      }
      .repos button {
        text-align: left;
        overflow-wrap: anywhere;
        padding: 14px;
      }
      .repos small {
        display: block;
        margin-top: 6px;
        font-weight: 400;
      }
      .warning {
        color: #92400e;
        background: #fff6dd;
        padding: 12px;
      }
      .page-title {
        gap: 12px;
        flex-wrap: wrap;
      }
      code {
        overflow-wrap: anywhere;
      }
    `,
  ],
})
export class Builds implements OnInit {
  picker = input(false);
  d = inject(Desk);
  destroy = inject(DestroyRef);
  owner = signal('');
  repos = signal<any[]>([]);
  selected = signal<any>(null);
  jobs = signal<any[]>([]);
  commits = signal<any[]>([]);
  commit = signal('');
  agent = signal<any>(null);
  filter = signal('');
  loading = signal(false);
  problem = signal('');
  targets = computed(() => this.repos().filter((r) => r.pkg));
  filtered = computed(() =>
    this.repos().filter((r) =>
      (r.repo + ' ' + (r.pkg || '')).toLowerCase().includes(this.filter().trim().toLowerCase()),
    ),
  );
  visible = computed(() => this.jobs().filter((j) => this.d.apps().some((a) => a.id === j.app)));
  gb(n: number) {
    return (n / 1073741824).toFixed(1);
  }
  time(n: number) {
    return new Date(n).toLocaleTimeString();
  }
  application(r: any) {
    return this.d.apps().find((a) => a.package_name === r.pkg);
  }
  label(r: any) {
    return !r.pkg
      ? r.status
      : !this.application(r)
        ? 'Register app'
        : r.ready
          ? 'Ready to build'
          : 'Signing setup';
  }
  duplicates(r: any) {
    return this.targets()
      .filter((x) => x.pkg === r.pkg && x.id !== r.id)
      .map((x) => x.repo.split('/')[1])
      .join(', ');
  }
  status(id: string) {
    return this.d.requests().find((q) => q.id === id)?.state || 'Refresh history';
  }
  ngOnInit() {
    if (!this.d.me()?.admin) return;
    if (this.picker()) void this.load();
    void this.refresh();
    const timer = setInterval(() => this.refresh(), 4000);
    this.destroy.onDestroy(() => clearInterval(timer));
  }
  async refresh() {
    try {
      const res = await this.d.api('/builds');
      this.jobs.set(res.jobs);
      this.agent.set(res.agent);
    } catch {
      this.agent.set(null);
    }
  }
  async load() {
    this.loading.set(true);
    this.selected.set(null);
    this.problem.set('');
    try {
      const data = await this.d.api('/builds', { action: 'list' });
      this.owner.set(data.owner);
      this.repos.set(data.repos);
    } catch (e: any) {
      this.problem.set(e.message);
    } finally {
      this.loading.set(false);
    }
  }
  async pick(r: any) {
    this.selected.set(r);
    this.commits.set([r]);
    this.commit.set(r.sha);
    this.problem.set('');
    if (!r.pkg || !r.ready) return;
    try {
      const commits = await this.d.api('/builds', { action: 'commits', id: r.id });
      if (this.selected() !== r) return;
      if (commits[0]?.sha !== r.sha) {
        this.commit.set('');
        this.problem.set('The branch changed. Rescan to select the new version.');
        return;
      }
      this.commits.set(commits);
    } catch {
      this.problem.set('Could not fetch commit history. Rescan to refresh.');
    }
  }
  register(r: any, name: string, cert: string) {
    this.d.run(
      () => this.d.api('/apps', { org: this.d.org(), name, package: r.pkg, cert }),
      'Registered. Configure signing once on the agent PC.',
    );
  }
  start(r: any, app: string, commit: string) {
    if (
      confirm(
        'Run npm and Gradle scripts from ' +
          r.repo +
          ' at ' +
          commit +
          ' on this PC, sign and prepare a mock internal release?',
      )
    )
      this.d.run(async () => {
        await this.d.api('/builds', {
          action: 'start',
          id: r.repoId || r.id,
          app,
          commit,
          auto: false,
        });
        await this.refresh();
      }, 'Build queued for internal review');
  }
  cancel(j: any) {
    this.d.run(
      () => this.d.api('/builds', { action: 'cancel', job: j.id }),
      'Cancellation requested',
    );
  }
}
