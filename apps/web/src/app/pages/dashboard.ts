import { Component, inject } from '@angular/core';
import { Desk } from '../desk';
import { ReleaseList } from './history';
@Component({
  imports: [ReleaseList],
  template: `<h1>Release dashboard</h1>
    <div class="cards">
      <div class="card">
        Applications
        <div class="metric">{{ d.apps().length }}</div>
      </div>
      <div class="card">
        Requests
        <div class="metric">{{ d.rows().length }}</div>
      </div>
    </div>
    @if (!d.org()) {
      <p>No organization assigned. Contact your administrator or create one in Settings.</p>
    }
    <h2>Recent activity</h2>
    <release-list [rows]="d.rows().slice(0, 5)" />`,
})
export class Dashboard {
  d = inject(Desk);
}
