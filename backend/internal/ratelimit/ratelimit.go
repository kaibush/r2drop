package ratelimit

import (
	"math"
	"sync"
	"time"
)

// Decision captures the outcome of a rate limit check.
type Decision struct {
	Allowed           bool
	Limit             int
	Remaining         int
	ResetAt           time.Time
	RetryAfterSeconds int
	LockedOut         bool
}

type windowEntry struct {
	timestamps []time.Time
}

// SlidingWindow implements a thread-safe per-key sliding window rate limiter.
type SlidingWindow struct {
	mu      sync.Mutex
	limit   int
	window  time.Duration
	entries map[string]*windowEntry
	stopCh  chan struct{}
}

func NewSlidingWindow(limit int, window time.Duration) *SlidingWindow {
	if limit <= 0 {
		limit = 10
	}
	if window <= 0 {
		window = time.Minute
	}
	sw := &SlidingWindow{
		limit:   limit,
		window:  window,
		entries: make(map[string]*windowEntry),
		stopCh:  make(chan struct{}),
	}
	go sw.cleanupLoop()
	return sw
}

func (s *SlidingWindow) Allow(key string) Decision {
	return s.allowAt(key, time.Now())
}

func (s *SlidingWindow) allowAt(key string, now time.Time) Decision {
	s.mu.Lock()
	defer s.mu.Unlock()

	cutoff := now.Add(-s.window)
	e, ok := s.entries[key]
	if !ok {
		e = &windowEntry{}
		s.entries[key] = e
	}

	// Evict expired timestamps
	valid := e.timestamps[:0]
	for _, ts := range e.timestamps {
		if ts.After(cutoff) {
			valid = append(valid, ts)
		}
	}
	e.timestamps = valid

	if len(e.timestamps) >= s.limit {
		oldest := e.timestamps[0]
		resetAt := oldest.Add(s.window)
		retrySec := int(math.Ceil(resetAt.Sub(now).Seconds()))
		if retrySec < 1 {
			retrySec = 1
		}
		return Decision{
			Allowed:           false,
			Limit:             s.limit,
			Remaining:         0,
			ResetAt:           resetAt,
			RetryAfterSeconds: retrySec,
		}
	}

	e.timestamps = append(e.timestamps, now)
	resetAt := e.timestamps[0].Add(s.window)
	return Decision{
		Allowed:   true,
		Limit:     s.limit,
		Remaining: s.limit - len(e.timestamps),
		ResetAt:   resetAt,
	}
}

func (s *SlidingWindow) Close() {
	select {
	case <-s.stopCh:
	default:
		close(s.stopCh)
	}
}

func (s *SlidingWindow) cleanupLoop() {
	ticker := time.NewTicker(2 * time.Minute)
	defer ticker.Stop()
	for {
		select {
		case <-ticker.C:
			s.mu.Lock()
			cutoff := time.Now().Add(-s.window)
			for k, e := range s.entries {
				valid := e.timestamps[:0]
				for _, ts := range e.timestamps {
					if ts.After(cutoff) {
						valid = append(valid, ts)
					}
				}
				if len(valid) == 0 {
					delete(s.entries, k)
				} else {
					e.timestamps = valid
				}
			}
			s.mu.Unlock()
		case <-s.stopCh:
			return
		}
	}
}

type failureState struct {
	failures    int
	lockedUntil time.Time
	lastSeen    time.Time
}

// LoginGuard protects authentication endpoints with both IP sliding-window throttling
// and progressive brute-force lockout on repeated failed credentials.
type LoginGuard struct {
	ipLimiter   *SlidingWindow
	mu          sync.Mutex
	maxFailures int
	lockout     time.Duration
	states      map[string]*failureState
	stopCh      chan struct{}
}

func NewLoginGuard(windowLimit int, windowDuration time.Duration, maxFailures int, lockoutPeriod time.Duration) *LoginGuard {
	if maxFailures <= 0 {
		maxFailures = 5
	}
	if lockoutPeriod <= 0 {
		lockoutPeriod = 15 * time.Minute
	}
	lg := &LoginGuard{
		ipLimiter:   NewSlidingWindow(windowLimit, windowDuration),
		maxFailures: maxFailures,
		lockout:     lockoutPeriod,
		states:      make(map[string]*failureState),
		stopCh:      make(chan struct{}),
	}
	go lg.cleanupLoop()
	return lg
}

// Check verifies whether an auth attempt from (ip, username) is allowed.
func (g *LoginGuard) Check(ip, username string) Decision {
	now := time.Now()

	// 1. Check lockout state first (both ip-level and ip+username-level)
	g.mu.Lock()
	keys := []string{"ip:" + ip}
	if username != "" {
		keys = append(keys, "acct:"+ip+":"+username)
	}
	for _, k := range keys {
		if st, ok := g.states[k]; ok && now.Before(st.lockedUntil) {
			retrySec := int(math.Ceil(st.lockedUntil.Sub(now).Seconds()))
			if retrySec < 1 {
				retrySec = 1
			}
			g.mu.Unlock()
			return Decision{
				Allowed:           false,
				Limit:             g.maxFailures,
				Remaining:         0,
				ResetAt:           st.lockedUntil,
				RetryAfterSeconds: retrySec,
				LockedOut:         true,
			}
		}
	}
	g.mu.Unlock()

	// 2. Apply IP sliding-window throttle
	return g.ipLimiter.allowAt(ip, now)
}

// RecordFailure increments failure counters and returns remaining attempts before lockout
// and lockout retry seconds if just locked out.
func (g *LoginGuard) RecordFailure(ip, username string) (remaining int, retryAfterSec int) {
	now := time.Now()
	g.mu.Lock()
	defer g.mu.Unlock()

	acctKey := "acct:" + ip + ":" + username
	ipKey := "ip:" + ip

	// Account+IP counter triggers after maxFailures
	remAcct, retryAcct := g.bumpLocked(acctKey, g.maxFailures, now)
	// Pure IP counter triggers after 2x maxFailures (prevents username spraying)
	remIP, retryIP := g.bumpLocked(ipKey, g.maxFailures*2, now)

	remaining = remAcct
	if remIP < remaining {
		remaining = remIP
	}
	retryAfterSec = retryAcct
	if retryIP > retryAfterSec {
		retryAfterSec = retryIP
	}
	return remaining, retryAfterSec
}

func (g *LoginGuard) bumpLocked(key string, threshold int, now time.Time) (int, int) {
	st, ok := g.states[key]
	if !ok || (!st.lockedUntil.IsZero() && now.After(st.lockedUntil)) {
		st = &failureState{}
		g.states[key] = st
	}
	st.failures++
	st.lastSeen = now
	if st.failures >= threshold {
		st.lockedUntil = now.Add(g.lockout)
		return 0, int(math.Ceil(g.lockout.Seconds()))
	}
	return threshold - st.failures, 0
}

// RecordSuccess clears failure history for the given IP and username.
func (g *LoginGuard) RecordSuccess(ip, username string) {
	g.mu.Lock()
	defer g.mu.Unlock()
	delete(g.states, "acct:"+ip+":"+username)
	delete(g.states, "ip:"+ip)
}

func (g *LoginGuard) Close() {
	g.ipLimiter.Close()
	select {
	case <-g.stopCh:
	default:
		close(g.stopCh)
	}
}

func (g *LoginGuard) cleanupLoop() {
	ticker := time.NewTicker(5 * time.Minute)
	defer ticker.Stop()
	for {
		select {
		case <-ticker.C:
			g.mu.Lock()
			cutoff := time.Now().Add(-g.lockout * 2)
			for k, st := range g.states {
				if st.lastSeen.Before(cutoff) && time.Now().After(st.lockedUntil) {
					delete(g.states, k)
				}
			}
			g.mu.Unlock()
		case <-g.stopCh:
			return
		}
	}
}
