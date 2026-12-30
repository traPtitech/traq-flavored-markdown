package wasm

import (
	"runtime"
	"sync"
	"sync/atomic"
	"weak"
)

// A scope invalidates its children synchronously without keeping unused handles alive.
type Scope struct {
	mu       sync.Mutex
	closed   bool
	children map[weak.Pointer[registration]]struct{}
}

type registration struct {
	owner   weak.Pointer[Scope]
	detach  func()
	cleanup runtime.Cleanup
}

func (s *Scope) attach(detach func()) (*registration, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if s.closed {
		return nil, failure(ErrorCodeDisposed, "owner is closed")
	}

	if s.children == nil {
		s.children = make(map[weak.Pointer[registration]]struct{})
	}

	owner := weak.Make(s)
	child := &registration{owner: owner, detach: detach}
	key := weak.Make(child)
	s.children[key] = struct{}{}

	// GC only prunes the index. Resource release belongs to Close.
	child.cleanup = runtime.AddCleanup(child, func(key weak.Pointer[registration]) {
		if scope := owner.Value(); scope != nil {
			scope.remove(key)
		}
	}, key)

	return child, nil
}

func (s *Scope) remove(key weak.Pointer[registration]) {
	s.mu.Lock()
	delete(s.children, key)
	s.mu.Unlock()
}

func (r *registration) unlink() {
	if r == nil {
		return
	}

	r.cleanup.Stop()
	if owner := r.owner.Value(); owner != nil {
		owner.remove(weak.Make(r))
	}
}

func (s *Scope) close() {
	s.mu.Lock()
	s.closed = true
	children := s.children
	s.children = nil
	s.mu.Unlock()

	for key := range children {
		if child := key.Value(); child != nil {
			child.detach()
		}
	}
}

// Plan lets a call finish with its original value even if a host step closes the owner.
type Plan[T any] struct {
	active atomic.Pointer[T]
	parent *registration
}

func (p *Plan[T]) Bind(owner *Scope, value *T) error {
	p.active.Store(value)
	parent, err := owner.attach(func() { p.active.Store(nil) })
	if err != nil {
		p.active.Store(nil)
		return err
	}

	p.parent = parent
	return nil
}

func (p *Plan[T]) Load() *T { return p.active.Load() }

// Take transfers responsibility for native cleanup to the first explicit closer.
func (p *Plan[T]) Take() *T {
	value := p.active.Swap(nil)
	if value != nil {
		p.parent.unlink()
	}

	return value
}
