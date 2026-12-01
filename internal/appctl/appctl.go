// Package appctl lets HTTP handlers ask the process to restart itself,
// which is how configuration edits are applied.
package appctl

import "sync"

var (
	mu        sync.Mutex
	restartFn func()
)

// SetRestart registers the restart callback owned by main.
func SetRestart(fn func()) {
	mu.Lock()
	restartFn = fn
	mu.Unlock()
}

// RequestRestart triggers an asynchronous restart. It returns false when the
// process was not started with restart support.
func RequestRestart() bool {
	mu.Lock()
	fn := restartFn
	mu.Unlock()
	if fn == nil {
		return false
	}
	go fn()
	return true
}
