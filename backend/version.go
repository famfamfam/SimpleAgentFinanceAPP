package main

import (
	"crypto/sha256"
	"fmt"
	"io/fs"
)

// A changed embedded asset changes sw.js, even if a release version was not bumped.
var assetVersion = func() string {
	hash := sha256.New()
	fs.WalkDir(assets, "web", func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if !entry.IsDir() {
			content, _ := assets.ReadFile(path)
			hash.Write([]byte(path + "\x00"))
			hash.Write(content)
		}
		return nil
	})
	return fmt.Sprintf("%x", hash.Sum(nil))[:16]
}()
