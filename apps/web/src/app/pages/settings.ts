import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Desk } from '../desk';
@Component({
  imports: [FormsModule],
  template: ` <h1>Settings</h1>
    <section class="card">
      <h2>{{ d.user() }}</h2>
      <code>{{ d.me().userId }}</code>
      <label>New password<input type="password" autocomplete="new-password" #password /></label
      ><button (click)="save(password.value); password.value = ''">Set password</button>
      <h3>Two-factor authentication</h3>
      <button (click)="enroll()">Set up authenticator</button>
      @if (secret()) {
        <p>Enter this key in your authenticator, then verify the code.</p>
        <code>{{ secret() }}</code>
      }
      <label>Authenticator code<input #code inputmode="numeric" /></label
      ><button (click)="verify(code.value); code.value = ''">Verify</button>
    </section>
    @if (d.me().admin) {
      <section class="card">
        <h2>Create organization</h2>
        <label>Name<input #name /></label
        ><label>Owner user ID<input #owner [value]="d.me().userId" /></label
        ><button (click)="post('/organizations', { name: name.value, owner: owner.value })">
          Create
        </button>
        @if (d.org()) {
          <button class="btn-danger" (click)="status('suspended')">Suspend selected</button
          ><button (click)="status('active')">Reactivate selected</button>
        }
      </section>
    }
    @if (d.org()) {
      <section class="card">
        <h2>Organization access</h2>
        <p>
          For owners and administrators. Use an email for a new invite or a user ID for an existing
          account.
        </p>
        <label>Invite email<input #email type="email" /></label
        ><label>Existing user ID<input #user /></label>
        <label
          >Role<select #role>
            <option>viewer</option>
            <option>developer</option>
            <option>admin</option>
          </select></label
        >
        <label
          >Assign application<select #app>
            <option value="">No new assignment</option>
            @for (a of d.apps(); track a.id) {
              <option [value]="a.id">{{ a.name }}</option>
            }
          </select></label
        >
        <button
          (click)="
            post('/members', {
              org: d.org(),
              email: email.value,
              user: user.value,
              role: role.value,
              app: app.value,
              active: true,
            })
          "
        >
          Grant access
        </button>
        <button
          class="btn-danger"
          (click)="
            post('/members', { org: d.org(), user: user.value, role: role.value, active: false })
          "
        >
          Disable member
        </button>
      </section>
    }`,
})
export class Settings {
  d = inject(Desk);
  secret = signal('');
  post(path: string, b: any) {
    if (confirm('Apply these changes?')) this.d.run(() => this.d.api(path, b), 'Saved');
  }
  status(status: string) {
    this.post('/status', { org: this.d.org(), status });
  }
  save(password: string) {
    this.d.run(async () => {
      if (password.length < 10) throw Error('Use at least 10 characters');
      const { error } = await this.d.auth.updateUser({ password });
      if (error) throw error;
    }, 'Password set');
  }
  enroll() {
    this.d.run(async () => {
      const factors = await this.d.auth.mfa.listFactors();
      if (factors.data?.totp.length) throw Error('Authenticator already enrolled');
      for (const f of factors.data?.all || [])
        if (f.factor_type === 'totp' && f.status === 'unverified')
          await this.d.auth.mfa.unenroll({ factorId: f.id });
      const { data, error } = await this.d.auth.mfa.enroll({ factorType: 'totp' });
      if (error) throw error;
      this.secret.set(data.totp.secret);
    });
  }
  verify(code: string) {
    this.d.run(async () => {
      await this.d.verify(code);
      this.secret.set('');
    }, 'Verified');
  }
}
