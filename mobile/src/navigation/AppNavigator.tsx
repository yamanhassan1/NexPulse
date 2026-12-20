import React from "react";
import { StyleSheet, View } from "react-native";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { DarkTheme, DefaultTheme, NavigationContainer } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { useAuth } from "../contexts/AuthContext";
import { useTheme } from "../contexts/ThemeContext";
import { ActivityScreen } from "../screens/ActivityScreen";
import { AiAssistantScreen } from "../screens/AiAssistantScreen";
import { CodeEditorScreen } from "../screens/CodeEditorScreen";
import { FileExplorerScreen } from "../screens/FileExplorerScreen";
import { HomeScreen } from "../screens/HomeScreen";
import { PreviewScreen } from "../screens/PreviewScreen";
import { ProfileScreen } from "../screens/ProfileScreen";
import { ProjectsScreen } from "../screens/ProjectsScreen";
import { ProjectWorkspaceScreen } from "../screens/ProjectWorkspaceScreen";
import { ProjectSearchScreen } from "../screens/ProjectSearchScreen";
import { SignInScreen } from "../screens/SignInScreen";
import { SplashScreen } from "../screens/SplashScreen";
import { SourceControlScreen } from "../screens/SourceControlScreen";
import { TerminalScreen } from "../screens/TerminalScreen";
import { Icon, type IconName } from "../components/icons";
import { FONTS, RADIUS } from "../theme/tokens";

const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();

const TAB_ICONS: Record<string, IconName> = {
  HomeTab: "home",
  ProjectsTab: "projects",
  AITab: "ai",
  ActivityTab: "activity",
  ProfileTab: "profile",
};

function MainTabs() {
  const { palette } = useTheme();
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarHideOnKeyboard: true,
        tabBarActiveTintColor: palette.accent,
        tabBarInactiveTintColor: palette.textSubtle,
        tabBarLabelStyle: {
          fontFamily: FONTS.sans.medium,
          fontSize: 10.5,
          letterSpacing: 0.1,
          marginTop: 1,
        },
        tabBarItemStyle: {
          paddingTop: 5,
          paddingBottom: 4,
        },
        tabBarStyle: {
          backgroundColor: palette.surfaceSubtle,
          borderTopColor: palette.separator,
          borderTopWidth: StyleSheet.hairlineWidth,
          elevation: 0,
          height: 60,
        },
        tabBarIcon: ({ color, focused }) => {
          const name = TAB_ICONS[route.name] ?? "square";
          return (
            <View style={tabStyles.iconSlot}>
              {focused ? (
                <View
                  style={[
                    tabStyles.activeIndicator,
                    { backgroundColor: palette.accent },
                  ]}
                />
              ) : null}
              <Icon
                name={name}
                size={20}
                color={color}
                strokeWidth={focused ? 2.1 : 1.75}
              />
            </View>
          );
        },
      })}
    >
      <Tab.Screen name="HomeTab" component={HomeScreen} options={{ title: "Home" }} />
      <Tab.Screen name="ProjectsTab" component={ProjectsScreen} options={{ title: "Projects" }} />
      <Tab.Screen name="AITab" component={AiAssistantScreen} options={{ title: "AI" }} />
      <Tab.Screen name="ActivityTab" component={ActivityScreen} options={{ title: "Activity" }} />
      <Tab.Screen name="ProfileTab" component={ProfileScreen} options={{ title: "Profile" }} />
    </Tab.Navigator>
  );
}

const tabStyles = StyleSheet.create({
  iconSlot: {
    alignItems: "center",
    justifyContent: "center",
    width: 36,
    height: 24,
  },
  activeIndicator: {
    position: "absolute",
    top: -10,
    width: 20,
    height: 2,
    borderRadius: RADIUS.full,
  },
});

export function AppNavigator() {
  const { user, bootstrapped } = useAuth();
  const { palette, isDark } = useTheme();

  if (!bootstrapped) {
    return <SplashScreen />;
  }

  const navTheme = {
    ...(isDark ? DarkTheme : DefaultTheme),
    colors: {
      ...(isDark ? DarkTheme.colors : DefaultTheme.colors),
      background: palette.bg,
      card: palette.surfaceSubtle,
      text: palette.text,
      border: palette.separator,
      primary: palette.accent,
    },
  };

  return (
    <NavigationContainer theme={navTheme}>
      <Stack.Navigator
        screenOptions={{
          headerShown: false,
          animation: "slide_from_right",
          contentStyle: { backgroundColor: palette.bg },
        }}
      >
        {!user ? (
          <Stack.Screen name="SignIn" component={SignInScreen} />
        ) : (
          <>
            <Stack.Screen name="MainTabs" component={MainTabs} />
            <Stack.Screen name="ProjectWorkspace" component={ProjectWorkspaceScreen} />
            <Stack.Screen name="FileExplorer" component={FileExplorerScreen} />
            <Stack.Screen name="CodeEditor" component={CodeEditorScreen} />
            <Stack.Screen name="ProjectSearch" component={ProjectSearchScreen} />
            <Stack.Screen name="SourceControl" component={SourceControlScreen} />
            <Stack.Screen name="Preview" component={PreviewScreen} />
            <Stack.Screen name="Terminal" component={TerminalScreen} />
          </>
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
}
