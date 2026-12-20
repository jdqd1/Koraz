-- Index only the image references of publicly readable guides.
CREATE INDEX IF NOT EXISTS content_items_published_guide_images
ON content_items USING gin (jsonb_path_query_array(content, '$.document.** ? (@.type == "image").attrs.src') jsonb_path_ops)
WHERE kind = 'guide' AND status = 'published' AND catalog_visibility = 'catalog';
