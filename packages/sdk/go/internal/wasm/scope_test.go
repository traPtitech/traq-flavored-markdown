package wasm

import (
	"errors"
	"sync"
	"testing"
)

func TestHandleRegistrationRacingWithShutdown(t *testing.T) {
	var scope Scope
	first, err := Bind(&scope, new(int))
	if err != nil {
		t.Fatal(err)
	}

	var callers sync.WaitGroup
	start := make(chan struct{})
	var handles [16]*Handle[int]

	for i := range handles {
		callers.Go(func() {
			<-start
			handle, err := Bind(&scope, new(int))
			if err != nil {
				var detail *Error
				if !errors.As(err, &detail) || detail.Code != ErrorCodeDisposed {
					t.Error(err)
				}

				return
			}

			handles[i] = handle
			if i%2 == 0 {
				handle.Take()
			}
		})
	}

	callers.Go(func() {
		<-start
		scope.close()
	})

	close(start)
	callers.Wait()

	if first.Load() != nil || first.Take() != nil {
		t.Fatal("closed scope left a child active")
	}

	for _, handle := range handles {
		if handle.Load() != nil {
			t.Fatal("concurrent registration outlived its owner")
		}
	}

	if handle, err := Bind(&scope, new(int)); handle != nil || err == nil {
		t.Fatal("closed scope accepted a new child")
	}
}
