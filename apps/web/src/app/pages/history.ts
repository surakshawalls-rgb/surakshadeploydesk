import { Component, inject, input } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Desk } from '../desk';
@Component({
  selector: 'release-list',
  imports: [FormsModule, DatePipe],
  template: ` @for (q of rows(); track q.id) {
      @let r = q.dd_deployment_revisions[0]; @let p = r.provider_snapshot;
      <article class="card">
        <span class="environment">{{ p.mode }} · {{ q.state }}</span>
        <h2>{{ p.name }} · {{ p.versionName }} ({{ p.version }})</h2>
        <p>
          {{ p.package }} · {{ p.source || 'New upload' }} → <strong>{{ p.target }}</strong> ·
          {{ p.fraction * 100 }}%
        </p>
        <small>{{ q.created_at | date: 'medium' }} · Requested by {{ q.requested_by }}</small>
        @for (n of p.notes; track n.language) {
          <p class="notes">
            <b>{{ n.language }}</b> {{ n.text }}
          </p>
        }
        <details>
          <summary>Verification details</summary>
          <p>Organization {{ q.org_id }}</p>
          <p>Certificate {{ p.cert }}</p>
          <p>Build {{ p.sha || 'Existing version' }}</p>
          @if (p.build) {
            <p>{{ p.build.repository }} ? {{ p.build.branch }}</p>
            <p>Commit {{ p.build.commit }}</p>
            @if (p.build.runner === 'local') {
              <p>Built locally</p>
            } @else {
              <p>GitHub run {{ p.build.run }}</p>
            }
          }
          <p>Manifest {{ r.manifest_hash }}</p>
        </details>
        @for (a of r.dd_approvals; track a.id) {
          <p>{{ a.decision }} · {{ a.approver_id }} · {{ a.comment }}</p>
        }
        @if (q.state === 'PENDING_APPROVAL') {
          @if (review() && d.me().admin) {
            <label>Decision comment<input #reason /></label
            ><label
              >Authenticator code<input #code inputmode="numeric" autocomplete="one-time-code"
            /></label>
            <button [disabled]="d.busy()" (click)="decide(q, code.value, reason.value, true)">
              Approve {{ p.target }}
            </button>
            <button
              class="btn-danger"
              [disabled]="d.busy()"
              (click)="decide(q, code.value, reason.value, false)"
            >
              Reject
            </button>
          } @else {
            <button class="btn-secondary" (click)="cancel(q.id)">Cancel request</button>
          }
        }
      </article>
    } @empty {
      <section class="card">No releases to show.</section>
    }`,
})
export class ReleaseList {
  d = inject(Desk);
  rows = input.required<any[]>();
  review = input(false);
  cancel(id: string) {
    if (confirm('Cancel this pending request?'))
      this.d.run(() => this.d.api('/requests/' + id + '/cancel', {}));
  }
  decide(q: any, code: string, reason: string, yes: boolean) {
    const r = q.dd_deployment_revisions[0],
      p = r.provider_snapshot;
    if (!yes && !reason.trim()) {
      this.d.message.set('Enter a rejection reason.');
      return;
    }
    if (
      confirm(
        (yes ? 'Approve ' : 'Reject ') +
          p.mode +
          ' deployment of ' +
          p.package +
          ' version ' +
          p.version +
          ' to ' +
          p.target +
          ' at ' +
          p.fraction * 100 +
          '%?',
      )
    )
      this.d.run(async () => {
        await this.d.verify(code);
        await this.d.api('/requests/' + q.id + '/decision', {
          hash: r.manifest_hash,
          reason,
          verdict: yes ? 'approved' : 'rejected',
        });
      }, 'Decision recorded');
  }
}
@Component({
  imports: [ReleaseList],
  template: '<h1>Release history</h1><release-list [rows]="d.rows()"/>',
})
export class History {
  d = inject(Desk);
}
