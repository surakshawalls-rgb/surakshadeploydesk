import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Desk } from '../desk';

type Repository = { id: number; repo: string; pkg?: string; ready: boolean };
@Component({
  imports: [RouterLink],
  template: ` <div class="page-title">
      <div>
        <h1>Setup guide</h1>
        <p>Register each Android app once, then reuse its signing profile for future builds.</p>
      </div>
      <a routerLink="/deploy" class="btn btn-primary">Open Deploy</a>
    </div>
    <section class="card">
      <div class="heading">
        <h2>Applications in {{ organization() || 'this organization' }}</h2>
        @if (d.me()?.admin) {
          <button class="btn-secondary" (click)="check()" [disabled]="loading()">
            {{ loading() ? 'Checking…' : 'Check again' }}
          </button>
        }
      </div>
      @if (error()) {
        <p role="status">{{ error() }}</p>
      }
      @for (a of d.apps(); track a.id) {
        <div class="entry">
          <div>
            <strong>{{ a.name }}</strong
            ><small>{{ a.package_name }}</small>
          </div>
          @if (d.me()?.admin) {
            @if (repos(); as list) {
              <div>
                @for (r of matches(a.package_name); track r.id) {
                  <div class="pair">
                    <code>{{ r.repo }}</code>
                    <span [class.good]="r.ready">{{
                      r.ready ? 'Signing configured' : 'No matching profile'
                    }}</span>
                  </div>
                } @empty {
                  No matching Android repository found
                }
              </div>
            } @else {
              <span>{{ loading() ? 'Checking signing…' : 'Signing status unknown' }}</span>
            }
          } @else {
            <span>Registered</span>
          }
        </div>
      } @empty {
        <p>
          No registered applications visible. Choose an organization above or register your first
          app.
        </p>
      }
      @if (d.me()?.admin) {
        <small
          >This check matches the Android package and the agent PC’s signing profile. The build
          verifies the certificate. No build is started.</small
        >
      }
    </section>
    <div class="layout">
      <section class="card">
        <h2>One-time setup</h2>
        <article>
          <b>1</b>
          <div>
            <h3>Identify the Android package</h3>
            <p>
              Select the organization above. In <a routerLink="/deploy">Deploy</a>, a Super Admin
              can select a GitHub repository and confirm its Android application ID. For an existing
              package, use its current registration.
            </p>
            <p>
              If two repositories share an ID, confirm which one owns the release before pairing. A
              new pairing replaces the previous profile.
            </p>
          </div>
        </article>
        <article>
          <b>2</b>
          <div>
            <h3>Register the application</h3>
            <p>
              In <a routerLink="/apps">Applications</a>, enter the display name, exact Android
              package and SHA-256 fingerprint of the <strong>upload certificate</strong>. Use the
              fingerprint for the key that signs your AAB. The Play app signing key may be
              different.
            </p>
            <p>
              Organization administrators can also register apps. For a new package, a Super Admin
              can register it directly in Deploy.
            </p>
          </div>
        </article>
        <article>
          <b>3</b>
          <div>
            <h3>Configure signing on the agent PC</h3>
            <p>
              Open Deploy, select the repository and copy the signing command shown for the
              registered app. It includes the application UUID and GitHub repository ID.
            </p>
            <p>
              Run it in PowerShell from the DeployDesk project folder under the Windows account that
              runs the agent. Enter the local keystore path and alias, then the passwords in the
              secure prompts. Press Enter at the second password prompt if both passwords match.
            </p>
            <p>
              Keep the keystore outside the project. Never put passwords in chat, GitHub, release
              notes or command arguments.
            </p>
          </div>
        </article>
        <article>
          <b>4</b>
          <div>
            <h3>Confirm the pairing</h3>
            <p>
              Choose <strong>Rescan</strong> in Deploy or <strong>Check again</strong> above. If
              signing is missing, check the repository ID, selected organization and Windows account
              before changing a profile.
            </p>
          </div>
        </article>
      </section>
      <aside>
        <section class="card">
          <h2>For each release</h2>
          <ol>
            <li>
              Start the local agent manually from the project folder.<code class="command"
                >npm run dev:agent</code
              >
            </li>
            <li>
              In <a routerLink="/deploy">Deploy</a>, select a repository and confirm the exact
              commit. The latest scanned commit is preselected. Only run code you trust on the agent
              PC.
            </li>
            <li>
              Click <strong>Build &amp; request approval</strong>. The agent fetches the code,
              increments the version, builds and signs the AAB, validates it and uploads it
              privately.
            </li>
            <li>
              Follow progress in <a routerLink="/builds">Builds</a>. A Super Admin reviews the
              commit, package, version, notes and track in
              <a routerLink="/approvals">Approvals</a> and verifies MFA for each decision.
            </li>
            <li>
              Check <a routerLink="/history">History</a>. <code>MOCK_SUBMITTED</code> means the
              simulation completed. Google Play received no release.
            </li>
          </ol>
          <p>
            Already have a signed bundle? Choose <strong>Upload or promote</strong> in Deploy. The
            same approval requirement applies.
          </p>
        </section>
        <section class="card evidence">
          <h2>What was tested</h2>
          <p>
            <strong>Fixture tests passed.</strong> Two commits from a disposable repository were
            checked out through the same cache. Tests covered version changes and package checks.
          </p>
          <p>
            <strong>Browser tests passed.</strong> Mock responses verified repository and commit
            selection, manual submission and approval at mobile and desktop widths.
          </p>
          <p>
            These tests created no application release. Each new app still needs a successful signed
            build to verify its own configuration.
          </p>
        </section>
      </aside>
    </div>`,
  styles: [
    `
      :host {
        display: block;
        line-height: 1.55;
      }
      h2,
      h3 {
        margin: 0;
        font-size: 19px;
      }
      h3 {
        font-size: 16px;
      }
      p,
      li {
        font-size: 14px;
        color: #425570;
        margin: 8px 0 12px;
      }
      .heading,
      .entry,
      .page-title,
      .pair {
        display: flex;
        justify-content: space-between;
        align-items: center;
        flex-wrap: wrap;
        gap: 10px;
      }
      .entry,
      article {
        border-top: 1px solid #e4ebf3;
        padding-top: 16px;
        margin-top: 16px;
      }
      .entry {
        padding-bottom: 8px;
      }
      .pair {
        margin: 4px 0;
      }
      small {
        display: block;
        color: #516682;
        font-size: 13px;
        margin-top: 4px;
      }
      .layout {
        display: grid;
        grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr);
        gap: 16px;
        align-items: start;
      }
      article {
        display: grid;
        grid-template-columns: 32px minmax(0, 1fr);
        gap: 12px;
      }
      article b {
        border-radius: 50%;
        display: grid;
        place-items: center;
        background: #e7f1fc;
        color: #155392;
        height: 32px;
      }
      span {
        font-size: 13px;
        border-radius: 20px;
        padding: 5px 10px;
        background: #eef3fa;
        color: #425570;
      }
      .good {
        color: #11644b;
        background: #ddf6eb;
      }
      ol {
        padding-left: 20px;
      }
      .command {
        display: block;
        background: #112b49;
        color: white;
        border-radius: 7px;
        padding: 10px 12px;
        margin: 8px 0;
      }
      .evidence {
        border-left: 4px solid #2674b8;
      }
      a:not(.btn) {
        color: #145c9c;
      }
      @media (max-width: 1060px) {
        .layout {
          grid-template-columns: 100%;
          gap: 0;
        }
      }
      @media (max-width: 500px) {
        .card {
          padding: 14px;
        }
        article {
          gap: 8px;
        }
      }
    `,
  ],
})
export class SetupGuide {
  d = inject(Desk);
  organization = computed(() => this.d.orgs().find((o) => o.id === this.d.org())?.name);
  repos = signal<Repository[] | null>(null);
  loading = signal(false);
  error = signal('');
  constructor() {
    if (this.d.me()?.admin) void this.check();
  }
  matches(pkg: string) {
    return this.repos()?.filter((r) => r.pkg === pkg) ?? [];
  }
  async check() {
    if (this.loading()) return;
    this.loading.set(true);
    this.error.set('');
    this.repos.set(null);
    try {
      const result = await this.d.api('/builds', { action: 'list' });
      this.repos.set(result.repos);
    } catch {
      this.error.set(
        'Could not check repository pairings. The setup steps below are still available.',
      );
    } finally {
      this.loading.set(false);
    }
  }
}
