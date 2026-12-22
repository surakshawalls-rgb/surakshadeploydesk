import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { Desk } from './desk';
@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, FormsModule],
  templateUrl: './app.html',
})
export class App {
  d = inject(Desk);
  email = '';
  password = '';
  login() {
    this.d.run(async () => {
      const { error } = await this.d.auth.signInWithPassword({
        email: this.email,
        password: this.password,
      });
      this.password = '';
      if (error) throw error;
    });
  }
  refresh() {
    this.d.run(async () => {});
  }
}
