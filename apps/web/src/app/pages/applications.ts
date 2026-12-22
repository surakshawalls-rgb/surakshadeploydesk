import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Desk } from '../desk';
@Component({
  imports: [FormsModule, RouterLink],
  template: ` <h1>Applications</h1>
    <p><a routerLink="/setup-guide">Registration and signing guide</a></p>
    @for (a of d.apps(); track a.id) {
      <article class="card">
        <h2>{{ a.name }}</h2>
        <code>{{ a.package_name }}</code>
        <p>
          @for (t of a.dd_tracks; track t.provider_track_id) {
            <span class="environment">{{ t.display_name }}</span>
          }
        </p>
      </article>
    }
    <section class="card">
      <h2>Register application</h2>
      <p>Requires organization administrator access and an authorized Google Play account.</p>
      <label>Display name<input [(ngModel)]="name" /></label>
      <label>Android package<input [(ngModel)]="pkg" /></label>
      <label>Upload certificate SHA-256<input [(ngModel)]="cert" /></label>
      <button [disabled]="!d.org() || d.busy()" (click)="save()">Register</button>
    </section>`,
})
export class Applications {
  d = inject(Desk);
  name = '';
  pkg = '';
  cert = '';
  save() {
    this.d.run(async () => {
      await this.d.api('/apps', {
        org: this.d.org(),
        name: this.name,
        package: this.pkg,
        cert: this.cert,
      });
      this.name = this.pkg = this.cert = '';
    }, 'Application registered');
  }
}
