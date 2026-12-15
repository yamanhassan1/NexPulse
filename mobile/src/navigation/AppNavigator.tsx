import React from "react";
import { Ionicons } from "@expo/vector-icons";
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
import { SignInScreen } from "../screens/SignInScreen";
import { SplashScreen } from "../screens/SplashScreen";
import { TerminalScreen } from "../screens/TerminalScreen";

const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();

function MainTabs() {
  const { palette } = useTheme();
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarHideOnKeyboard: true,
        tabBarActiveTintColor: palette.accent,
        tabBarInactiveTintColor: palette.textSubtle,
        tabBarStyle: {
          backgroundColor: palette.bgElevated,
          borderTopColor: palette.border,
        },
        tabBarIcon: ({ color, size, focused }) => {
          const icons: Record<string, [keyof typeof Ionicons.glyphMap, keyof typeof Ionicons.glyphMap]> = {
            HomeTab: ["home", "home-outline"],
            ProjectsTab: ["folder", "folder-outline"],
            AITab: ["sparkles", "sparkles-outline"],
            ActivityTab: ["pulse", "pulse-outline"],
            ProfileTab: ["person", "person-outline"],
          };
          const pair = icons[route.name] || ["ellipse", "ellipse-outline"];
          return <Ionicons name={focused ? pair[0] : pair[1]} size={size} color={color} />;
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
            <Stack.Screen name="Preview" component={PreviewScreen} />
            <Stack.Screen name="Terminal" component={TerminalScreen} />
          </>
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
}
