package main

import (
	"context"
	"embed"
	"errors"
	"io/fs"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
)

//go:embed web/*
var assets embed.FS

var buildVersion = "dev"

type App struct {
	db                   *pgxpool.Pool
	redis                *redis.Client
	secret               string
	registrationPassword string
	origin               string
	secure               bool
	openrouter           string
	model                string
	client               *http.Client
}

func main() {
	if len(os.Args) > 1 && os.Args[1] == "healthcheck" {
		client := http.Client{Timeout: 3 * time.Second}
		_, port, err := net.SplitHostPort(env("LISTEN_ADDR", ":8080"))
		if err != nil {
			os.Exit(1)
		}
		response, err := client.Get("http://" + net.JoinHostPort("127.0.0.1", port) + "/api/health")
		if err != nil {
			os.Exit(1)
		}
		response.Body.Close()
		if response.StatusCode != http.StatusOK {
			os.Exit(1)
		}
		return
	}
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
	registrationPassword := os.Getenv("REGISTRATION_PASSWORD")
	if registrationPassword == "" {
		return errors.New("REGISTRATION_PASSWORD must be set")
	}
	if _, err := aiDailyBudget(); err != nil {
		return err
	}
	pool, err := pgxpool.New(ctx, os.Getenv("DATABASE_URL"))
	if err != nil {
		return err
	}
	defer pool.Close()
	migrationCtx, cancel := context.WithTimeout(ctx, time.Minute)
	err = migrate(migrationCtx, pool, migrationFiles)
	cancel()
	if err != nil {
		return err
	}
	if len(os.Args) > 1 && os.Args[1] == "migrate" {
		return nil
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
	a := &App{db: pool, redis: cache, secret: secret, registrationPassword: registrationPassword, origin: strings.TrimRight(os.Getenv("PUBLIC_URL"), "/"), secure: os.Getenv("SECURE_COOKIES") == "true", openrouter: os.Getenv("OPENROUTER_API_KEY"), model: env("OPENROUTER_MODEL", "xiaomi/mimo-v2.6-flash"), client: &http.Client{Timeout: 75 * time.Second}}
	go a.cleanup(ctx)
	server := &http.Server{Addr: env("LISTEN_ADDR", ":8080"), Handler: a.routes(), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 30 * time.Second, WriteTimeout: 90 * time.Second, IdleTimeout: 60 * time.Second, MaxHeaderBytes: 16384}
	return serve(ctx, server)
}

func serve(ctx context.Context, server *http.Server) error {
	stopped := make(chan error, 1)
	go func() {
		<-ctx.Done()
		shutdown, cancel := context.WithTimeout(context.Background(), 75*time.Second)
		defer cancel()
		err := server.Shutdown(shutdown)
		if err != nil {
			server.Close()
		}
		stopped <- err
	}()
	slog.Info("listening", "address", server.Addr)
	err := server.ListenAndServe()
	if errors.Is(err, http.ErrServerClosed) {
		// Keep database and Redis connections open until active handlers finish.
		return <-stopped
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
	files := http.FileServer(http.FS(sub))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/sw.js" {
			content, _ := assets.ReadFile("web/sw.js")
			w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
			w.Write([]byte(strings.Replace(string(content), "finance-dev", "finance-"+assetVersion, 1)))
			return
		}
		files.ServeHTTP(w, r)
	})
}
