package ratelimit

import (
	"testing"
	"time"
)

func TestSlidingWindowLimit(t *testing.T) {
	sw := NewSlidingWindow(3, 10*time.Second)
	defer sw.Close()

	base := time.Now()
	for i := 0; i < 3; i++ {
		d := sw.allowAt("1.2.3.4", base.Add(time.Duration(i)*time.Second))
		if !d.Allowed {
			t.Fatalf("attempt %d should be allowed", i+1)
		}
	}

	d := sw.allowAt("1.2.3.4", base.Add(4*time.Second))
	if d.Allowed {
		t.Fatal("4th attempt inside window should be blocked")
	}
	if d.RetryAfterSeconds < 1 {
		t.Fatalf("expected positive retry after, got %d", d.RetryAfterSeconds)
	}

	// After window passes, allowed again
	d = sw.allowAt("1.2.3.4", base.Add(11*time.Second))
	if !d.Allowed {
		t.Fatal("attempt after window expiration should be allowed")
	}
}

func TestLoginGuardLockoutAndReset(t *testing.T) {
	lg := NewLoginGuard(20, time.Minute, 3, 5*time.Minute)
	defer lg.Close()

	ip := "10.0.0.1"
	user := "admin"

	for i := 0; i < 2; i++ {
		d := lg.Check(ip, user)
		if !d.Allowed {
			t.Fatalf("attempt %d should be allowed before lockout", i+1)
		}
		rem, retry := lg.RecordFailure(ip, user)
		if rem != 2-i || retry != 0 {
			t.Fatalf("unexpected remaining=%d retry=%d", rem, retry)
		}
	}

	// 3rd failure triggers lockout
	rem, retry := lg.RecordFailure(ip, user)
	if rem != 0 || retry <= 0 {
		t.Fatalf("expected lockout on 3rd failure, got rem=%d retry=%d", rem, retry)
	}

	d := lg.Check(ip, user)
	if d.Allowed || !d.LockedOut {
		t.Fatal("expected user to be locked out")
	}

	// RecordSuccess clears lockout
	lg.RecordSuccess(ip, user)
	d = lg.Check(ip, user)
	if !d.Allowed {
		t.Fatal("expected user to be allowed after RecordSuccess")
	}
}
