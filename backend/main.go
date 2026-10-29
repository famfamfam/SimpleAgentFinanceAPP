package main

import (
	"context"
	"embed"
	"errors"
	"io/fs"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
)

//go:embed schema.sql
var schema string

//go:embed web/*
var assets embed.FS

type App struct {
	db         *pgxpool.Pool
	redis      *redis.Client
	secret     string
	origin     string
	secure     bool
	openrouter string
	model      string
	client     *http.Client
}

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := run(ctx); err != nil {
		slog.Error("server stopped", "error", err)
		os.Exit(1)
	}
}
func run(ctx context.Context) error {
	secret := os.Getenv("APP_SECRET")
	if len(secret) < 32 {
		return errors.New("APP_SECRET must have at least 32 characters")
	}
	pool, err := pgxpool.New(ctx, os.Getenv("DATABASE_URL"))
	if err != nil {
		return err
	}
	defer pool.Close()
	migration, err := pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer migration.Rollback(ctx)
	if _, err = migration.Exec(ctx, "SELECT pg_advisory_xact_lock(81499001)"); err != nil {
		return err
	}
	if _, err = migration.Exec(ctx, schema); err != nil {
		return err
	}
	if err = migration.Commit(ctx); err != nil {
		return err
	}
	opt, err := redis.ParseURL(env("REDIS_URL", "redis://localhost:6379/0"))
	if err != nil {
		return err
	}
	cache := redis.NewClient(opt)
	defer cache.Close()
	if err = cache.Ping(ctx).Err(); err != nil {
		return err
	}
	a := &App{db: pool, redis: cache, secret: secret, origin: strings.TrimRight(os.Getenv("PUBLIC_URL"), "/"), secure: os.Getenv("SECURE_COOKIES") == "true", openrouter: os.Getenv("OPENROUTER_API_KEY"), model: env("OPENROUTER_MODEL", "xiaomi/mimo-v2.6-flash"), client: &http.Client{Timeout: 75 * time.Second}}
	go a.cleanup(ctx)
	server := &http.Server{Addr: env("LISTEN_ADDR", ":8080"), Handler: a.routes(), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 30 * time.Second, WriteTimeout: 90 * time.Second, IdleTimeout: 60 * time.Second, MaxHeaderBytes: 16384}
	go func() {
		<-ctx.Done()
		shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		server.Shutdown(shutdown)
	}()
	slog.Info("listening", "address", server.Addr)
	err = server.ListenAndServe()
	if errors.Is(err, http.ErrServerClosed) {
		return nil
	}
	return err
}

func (a *App) cleanup(ctx context.Context) {
	ticker := time.NewTicker(time.Hour)
	defer ticker.Stop()
	for {
		if err := a.cleanupExpired(ctx); err != nil && ctx.Err() == nil {
			slog.Warn("cleanup failed", "error", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}
func (a *App) cleanupExpired(ctx context.Context) error {
	for _, query := range []string{
		`DELETE FROM assistant_requests WHERE created_at < now()-interval '30 days'`,
		`DELETE FROM imports WHERE NOT applied AND created_at < now()-interval '7 days'`,
		`DELETE FROM invitations WHERE expires_at < now()-interval '1 day'`,
		`DELETE FROM sessions WHERE expires_at < now()`,
		`DELETE FROM integrations WHERE expires_at < now()`,
	} {
		if _, err := a.db.Exec(ctx, query); err != nil {
			return err
		}
	}
	return nil
}
func env(name, fallback string) string {
	if value := os.Getenv(name); value != "" {
		return value
	}
	return fallback
}
func staticFiles() http.Handler {
	sub, _ := fs.Sub(assets, "web")
	return http.FileServer(http.FS(sub))
}
