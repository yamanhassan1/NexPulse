import React from "react";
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
import { FONTS } from "../theme/tokens";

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
          fontSize: 11,
        },
        tabBarStyle: {
          backgroundColor: palette.bgElevated,
          borderTopColor: palette.border,
        },
        tabBarIcon: ({ color, size }) => {
          const name = TAB_ICONS[route.name] ?? "square";
          return <Icon name={name} size={size} color={color} />;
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
      card: palette.bgElevated,
      text: palette.text,
      border: palette.border,
      primary: palette.accent,
    },
  };

  return (
    <NavigationContainer theme={navTheme}>
      <Stack.Navigator screenOptions={{ headerShown: false }}>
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
