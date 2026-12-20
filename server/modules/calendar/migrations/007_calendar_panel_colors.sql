-- The wall's calendar paint choice. It lives with the wall's adding switch so
-- one row owns the wall's settings; the default keeps the panel's own colors.
ALTER TABLE calendar_wall_setting ADD COLUMN panel_color_mode TEXT NOT NULL DEFAULT 'default' CHECK (panel_color_mode IN ('default', 'calendar'));
