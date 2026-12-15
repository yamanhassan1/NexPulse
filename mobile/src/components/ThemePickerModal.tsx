import React, { useMemo, useState } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "../contexts/ThemeContext";
import { ICON_SIZES, RADIUS, SPACING, TYPOGRAPHY } from "../theme/tokens";
import type { ThemeType } from "../theme/themes";

interface Props {
  visible: boolean;
  onClose: () => void;
}

type TypeFilter = "all" | ThemeType | "favorites" | "recents";

const TYPE_FILTERS: { id: TypeFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "favorites", label: "Favorites" },
  { id: "recents", label: "Recent" },
  { id: "dark", label: "Dark" },
  { id: "light", label: "Light" },
];

const ThemePreview = ({
  colors,
  active,
}: {
  colors: { bg: string; sidebar: string; panel: string; border: string; accent: string; fg: string };
  active: boolean;
}) => (
  <View
    style={[
      styles.preview,
      { backgroundColor: colors.bg, borderColor: active ? colors.accent : colors.border },
    ]}
  >
    <View style={[styles.previewSidebar, { backgroundColor: colors.sidebar }]}>
      <View style={[styles.previewLine, { backgroundColor: colors.fg, opacity: 0.35, width: 10 }]} />
      <View style={[styles.previewLine, { backgroundColor: colors.fg, opacity: 0.2, width: 8 }]} />
      <View style={[styles.previewLine, { backgroundColor: colors.accent, width: 12 }]} />
    </View>
    <View style={[styles.previewPanel, { backgroundColor: colors.panel }]}>
      <View style={[styles.previewLine, { backgroundColor: colors.accent, width: 22 }]} />
      <View style={[styles.previewLine, { backgroundColor: colors.fg, opacity: 0.4, width: 32 }]} />
      <View style={[styles.previewLine, { backgroundColor: colors.fg, opacity: 0.25, width: 26 }]} />
      <View style={[styles.previewLine, { backgroundColor: colors.fg, opacity: 0.4, width: 18 }]} />
    </View>
  </View>
);

/**
 * Native counterpart of the web theme picker. Lists every built-in web theme
 * with the same names, descriptions, categories, favourites and recents.
 */
export function ThemePickerModal({ visible, onClose }: Props) {
  const {
    palette,
    themeId,
    themes,
    favorites,
    recents,
    setTheme,
    toggleFavorite,
    followSystem,
    setFollowSystem,
  } = useTheme();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<TypeFilter>("all");

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const byId = new Map(themes.map((theme) => [theme.id, theme]));
    const ordered =
      filter === "favorites"
        ? favorites.map((id) => byId.get(id)).filter(Boolean)
        : filter === "recents"
          ? recents.map((id) => byId.get(id)).filter(Boolean)
          : themes;

    return ordered.filter((theme) => {
      if (!theme) return false;
      if ((filter === "dark" || filter === "light") && theme.type !== filter) return false;
      if (!needle) return true;
      return `${theme.name} ${theme.description} ${theme.type} ${theme.categories.join(" ")}`
        .toLowerCase()
        .includes(needle);
    });
  }, [themes, favorites, recents, filter, search]);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={styles.backdropFill} onPress={onClose} accessibilityLabel="Close theme picker" />
        <View
          style={[
            styles.sheet,
            { backgroundColor: palette.bgElevated, borderColor: palette.border },
          ]}
        >
          <View style={styles.headerRow}>
            <View style={styles.flex}>
              <Text style={[TYPOGRAPHY.subtitle, { color: palette.text }]}>Themes</Text>
              <Text style={[TYPOGRAPHY.micro, { color: palette.textSubtle }]}>
                {themes.length} built-in themes shared with the web app
              </Text>
            </View>
            <Pressable onPress={onClose} hitSlop={8} accessibilityLabel="Close">
              <Ionicons name="close" size={ICON_SIZES.md} color={palette.textMuted} />
            </Pressable>
          </View>

          <Pressable
            onPress={() => void setFollowSystem(!followSystem)}
            style={[
              styles.followRow,
              {
                borderColor: followSystem ? palette.accent : palette.border,
                backgroundColor: followSystem ? palette.accentMuted : palette.surface,
              },
            ]}
            accessibilityRole="switch"
            accessibilityState={{ checked: followSystem }}
          >
            <Ionicons
              name="phone-portrait-outline"
              size={ICON_SIZES.sm}
              color={followSystem ? palette.accent : palette.textMuted}
            />
            <View style={styles.flex}>
              <Text style={[TYPOGRAPHY.bodyMedium, { color: palette.text }]}>
                Follow system appearance
              </Text>
              <Text style={[TYPOGRAPHY.micro, { color: palette.textSubtle }]}>
                Switch between the default dark and light theme automatically
              </Text>
            </View>
            <Ionicons
              name={followSystem ? "checkbox" : "square-outline"}
              size={ICON_SIZES.md}
              color={followSystem ? palette.accent : palette.textSubtle}
            />
          </Pressable>

          <View style={[styles.searchRow, { borderColor: palette.border, backgroundColor: palette.surface }]}>
            <Ionicons name="search-outline" size={ICON_SIZES.sm} color={palette.textSubtle} />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Search themes..."
              placeholderTextColor={palette.textSubtle}
              style={[TYPOGRAPHY.body, styles.flex, { color: palette.text }]}
            />
            {search ? (
              <Pressable onPress={() => setSearch("")} hitSlop={8} accessibilityLabel="Clear search">
                <Ionicons name="close-circle" size={ICON_SIZES.sm} color={palette.textSubtle} />
              </Pressable>
            ) : null}
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
            {TYPE_FILTERS.map((item) => {
              const active = filter === item.id;
              return (
                <Pressable
                  key={item.id}
                  onPress={() => setFilter(item.id)}
                  style={[
                    styles.filterChip,
                    {
                      borderColor: active ? palette.accent : palette.border,
                      backgroundColor: active ? palette.accentMuted : palette.surface,
                    },
                  ]}
                >
                  <Text style={[TYPOGRAPHY.micro, { color: active ? palette.accent : palette.textMuted }]}>
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
            {filtered.length === 0 ? (
              <Text style={[TYPOGRAPHY.body, { color: palette.textMuted, padding: SPACING.md }]}>
                No themes match this filter.
              </Text>
            ) : (
              filtered.map((theme) => {
                if (!theme) return null;
                const active = theme.id === themeId;
                const isFavorite = favorites.includes(theme.id);
                return (
                  <Pressable
                    key={theme.id}
                    onPress={() => {
                      void setTheme(theme.id);
                      onClose();
                    }}
                    style={[
                      styles.themeRow,
                      {
                        borderColor: active ? palette.accent : palette.border,
                        backgroundColor: active ? palette.accentMuted : palette.surface,
                      },
                    ]}
                  >
                    <ThemePreview
                      colors={{
                        bg: theme.palette.bg,
                        sidebar: theme.palette.surfaceSubtle,
                        panel: theme.palette.surface,
                        border: theme.palette.border,
                        accent: theme.palette.accent,
                        fg: theme.palette.text,
                      }}
                      active={active}
                    />
                    <View style={styles.flex}>
                      <View style={styles.nameRow}>
                        <Text numberOfLines={1} style={[TYPOGRAPHY.bodyMedium, { color: palette.text }]}>
                          {theme.name}
                        </Text>
                        <View style={[styles.typeBadge, { borderColor: palette.border }]}>
                          <Text style={[TYPOGRAPHY.micro, { color: palette.textSubtle }]}>
                            {theme.type}
                          </Text>
                        </View>
                      </View>
                      <Text numberOfLines={2} style={[TYPOGRAPHY.micro, { color: palette.textSubtle }]}>
                        {theme.description}
                      </Text>
                    </View>
                    <Pressable
                      onPress={() => void toggleFavorite(theme.id)}
                      hitSlop={8}
                      accessibilityLabel={isFavorite ? "Remove from favorites" : "Add to favorites"}
                    >
                      <Ionicons
                        name={isFavorite ? "star" : "star-outline"}
                        size={ICON_SIZES.md}
                        color={isFavorite ? palette.warning : palette.textSubtle}
                      />
                    </Pressable>
                    {active ? (
                      <Ionicons name="checkmark-circle" size={ICON_SIZES.md} color={palette.accent} />
                    ) : null}
                  </Pressable>
                );
              })
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.55)", justifyContent: "flex-end" },
  backdropFill: { flex: 1 },
  sheet: {
    borderTopLeftRadius: RADIUS.xl,
    borderTopRightRadius: RADIUS.xl,
    borderTopWidth: 1,
    padding: SPACING.lg,
    gap: SPACING.sm,
    maxHeight: "90%",
  },
  flex: { flex: 1 },
  headerRow: { flexDirection: "row", alignItems: "center", gap: SPACING.sm },
  followRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    padding: SPACING.sm,
  },
  searchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    minHeight: 40,
  },
  filterRow: { flexDirection: "row", gap: SPACING.xs, paddingVertical: SPACING.xs },
  filterChip: {
    borderWidth: 1,
    borderRadius: RADIUS.full,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 4,
  },
  list: { maxHeight: 430 },
  listContent: { gap: SPACING.xs, paddingBottom: SPACING.md },
  themeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    padding: SPACING.sm,
  },
  preview: {
    width: 54,
    height: 40,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    flexDirection: "row",
    overflow: "hidden",
  },
  previewSidebar: { width: 16, padding: 3, gap: 3 },
  previewPanel: { flex: 1, padding: 4, gap: 3 },
  previewLine: { height: 3, borderRadius: 1.5 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: SPACING.xs },
  typeBadge: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.sm,
    paddingHorizontal: 4,
    paddingVertical: 1,
  },
});
