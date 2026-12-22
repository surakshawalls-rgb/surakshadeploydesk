import { Component, inject } from '@angular/core';
import { Desk } from '../desk';
import { ReleaseList } from './history';
@Component({
  imports: [ReleaseList],
  template: `<h1>Approvals</h1>
    @if (d.me().admin) {
      <p>All organizations · Verify each destination and rollout before approval.</p>
      <release-list [rows]="d.pending()" [review]="true" />
    } @else {
      Super Admin access required.
    }`,
})
export class Approvals {
  d = inject(Desk);
}
